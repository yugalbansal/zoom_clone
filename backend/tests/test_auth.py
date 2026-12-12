def test_signup_login_and_me(client):
    response = client.post(
        "/api/auth/signup",
        json={"name": "Test User", "email": "test@example.com", "password": "Password@1"},
    )
    assert response.status_code == 201
    assert response.json()["email"] == "test@example.com"
    # The session cookie must be httpOnly so page scripts cannot read it.
    assert "httponly" in response.headers["set-cookie"].lower()

    assert client.get("/api/auth/me").json()["name"] == "Test User"

    client.post("/api/auth/logout")
    assert client.get("/api/auth/me").status_code == 401

    response = client.post(
        "/api/auth/login",
        json={"email": "test@example.com", "password": "Password@1"},
    )
    assert response.status_code == 200


def test_signup_rejects_duplicate_email(client):
    payload = {"name": "Test User", "email": "dup@example.com", "password": "Password@1"}
    assert client.post("/api/auth/signup", json=payload).status_code == 201
    assert client.post("/api/auth/signup", json=payload).status_code == 409


def test_login_rejects_wrong_password(client):
    client.post(
        "/api/auth/signup",
        json={"name": "Test User", "email": "test@example.com", "password": "Password@1"},
    )
    client.post("/api/auth/logout")
    response = client.post(
        "/api/auth/login",
        json={"email": "test@example.com", "password": "wrong-password"},
    )
    assert response.status_code == 401


def test_demo_login_gives_visitor_own_workspace(client):
    response = client.post("/api/auth/demo")
    assert response.status_code == 200
    body = response.json()
    # Each visitor gets an isolated demo account, never the shared one.
    assert body["email"].startswith("demo+")
    assert body["is_demo"] is True
    titles = [m["title"] for m in client.get("/api/meetings/upcoming").json()]
    assert "Product sync" in titles


def test_me_requires_authentication(client):
    assert client.get("/api/auth/me").status_code == 401


def test_logout_all_revokes_copied_session_cookie(client):
    response = client.post(
        "/api/auth/signup",
        json={"name": "Session User", "email": "session@example.com", "password": "Password@1"},
    )
    token = response.cookies["access_token"]
    second_device = type(client)(app=client.app)
    second_device.cookies.set("access_token", token)
    assert second_device.get("/api/auth/me").status_code == 200

    assert client.post("/api/auth/logout-all").status_code == 200
    assert second_device.get("/api/auth/me").status_code == 401
