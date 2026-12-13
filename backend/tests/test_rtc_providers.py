"""TURN provider combination: every configured provider contributes
servers, a failing provider falls through to the rest, and port-53
URLs (which browsers refuse) are dropped."""

import pytest

from app.core.config import get_settings
from app.routers import rtc


@pytest.fixture(autouse=True)
def clean_turn_settings(monkeypatch):
    settings = get_settings()
    for field in (
        "cloudflare_turn_key_id",
        "cloudflare_turn_api_token",
        "metered_turn_domain",
        "metered_turn_api_key",
        "turn_urls",
        "turn_secret",
        "turn_username",
        "turn_credential",
    ):
        monkeypatch.setattr(settings, field, "")
    rtc._cache.clear()
    yield settings
    rtc._cache.clear()


def all_urls(servers):
    urls = []
    for server in servers:
        value = server["urls"]
        urls.extend(value if isinstance(value, list) else [value])
    return urls


def test_providers_combine_and_port_53_is_dropped(clean_turn_settings, monkeypatch):
    settings = clean_turn_settings
    monkeypatch.setattr(settings, "cloudflare_turn_key_id", "key")
    monkeypatch.setattr(settings, "cloudflare_turn_api_token", "token")
    monkeypatch.setattr(settings, "metered_turn_domain", "app.metered.live")
    monkeypatch.setattr(settings, "metered_turn_api_key", "api-key")
    monkeypatch.setattr(settings, "turn_urls", "turn:static.example.com:3478")
    monkeypatch.setattr(settings, "turn_username", "static-user")
    monkeypatch.setattr(settings, "turn_credential", "static-pass")
    monkeypatch.setattr(
        rtc,
        "_cloudflare",
        lambda key, token: [
            {"urls": ["turn:turn.cloudflare.com:3478?transport=udp", "turn:turn.cloudflare.com:53?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], "username": "cf", "credential": "cf-pass"}
        ],
    )
    monkeypatch.setattr(
        rtc,
        "_metered",
        lambda domain, key: [
            {"urls": "turns:app.metered.live:443?transport=tcp", "username": "m", "credential": "m-pass"}
        ],
    )

    urls = all_urls(rtc.turn_servers(7))
    assert "turn:turn.cloudflare.com:3478?transport=udp" in urls
    assert "turns:turn.cloudflare.com:443?transport=tcp" in urls
    assert "turns:app.metered.live:443?transport=tcp" in urls
    assert "turn:static.example.com:3478" in urls
    assert not any(":53" in url for url in urls)


def test_provider_failure_falls_through_to_remaining_providers(clean_turn_settings, monkeypatch):
    settings = clean_turn_settings
    monkeypatch.setattr(settings, "cloudflare_turn_key_id", "key")
    monkeypatch.setattr(settings, "cloudflare_turn_api_token", "token")
    monkeypatch.setattr(settings, "metered_turn_domain", "app.metered.live")
    monkeypatch.setattr(settings, "metered_turn_api_key", "api-key")
    monkeypatch.setattr(settings, "turn_urls", "turn:static.example.com:3478")
    monkeypatch.setattr(settings, "turn_username", "static-user")
    monkeypatch.setattr(settings, "turn_credential", "static-pass")

    def broken(key, token):
        raise RuntimeError("provider down")

    monkeypatch.setattr(rtc, "_cloudflare", broken)
    monkeypatch.setattr(
        rtc,
        "_metered",
        lambda domain, key: [{"urls": ["turns:app.metered.live:443?transport=tcp"], "username": "m", "credential": "m-pass"}],
    )

    urls = all_urls(rtc.turn_servers(7))
    assert urls == ["turns:app.metered.live:443?transport=tcp", "turn:static.example.com:3478"]


def test_all_providers_down_still_serves_static(clean_turn_settings, monkeypatch):
    settings = clean_turn_settings
    monkeypatch.setattr(settings, "metered_turn_domain", "app.metered.live")
    monkeypatch.setattr(settings, "metered_turn_api_key", "api-key")
    monkeypatch.setattr(settings, "turn_urls", "turn:static.example.com:3478")
    monkeypatch.setattr(settings, "turn_username", "static-user")
    monkeypatch.setattr(settings, "turn_credential", "static-pass")
    monkeypatch.setattr(rtc, "_metered", lambda domain, key: (_ for _ in ()).throw(RuntimeError("down")))

    assert all_urls(rtc.turn_servers(7)) == ["turn:static.example.com:3478"]


def test_no_providers_returns_empty(clean_turn_settings):
    assert rtc.turn_servers(7) == []


def test_coturn_rest_combines_with_metered(clean_turn_settings, monkeypatch):
    settings = clean_turn_settings
    monkeypatch.setattr(settings, "metered_turn_domain", "app.metered.live")
    monkeypatch.setattr(settings, "metered_turn_api_key", "api-key")
    monkeypatch.setattr(settings, "turn_urls", "turn:coturn.example.com:3478")
    monkeypatch.setattr(settings, "turn_secret", "s3cret")
    monkeypatch.setattr(
        rtc,
        "_metered",
        lambda domain, key: [{"urls": ["turns:app.metered.live:443?transport=tcp"], "username": "m", "credential": "m-pass"}],
    )

    servers = rtc.turn_servers(9)
    urls = all_urls(servers)
    assert "turns:app.metered.live:443?transport=tcp" in urls
    assert "turn:coturn.example.com:3478" in urls
    coturn = next(server for server in servers if "coturn.example.com" in str(server["urls"]))
    assert coturn["username"].endswith(":9")
    assert coturn["credential"]


def test_provider_responses_are_cached(clean_turn_settings, monkeypatch):
    settings = clean_turn_settings
    monkeypatch.setattr(settings, "metered_turn_domain", "app.metered.live")
    monkeypatch.setattr(settings, "metered_turn_api_key", "api-key")
    calls = {"count": 0}

    def fetch(domain, key):
        calls["count"] += 1
        return [{"urls": ["turns:app.metered.live:443?transport=tcp"], "username": "m", "credential": "m-pass"}]

    monkeypatch.setattr(rtc, "_metered", fetch)
    rtc.turn_servers(7)
    rtc.turn_servers(7)
    assert calls["count"] == 1
