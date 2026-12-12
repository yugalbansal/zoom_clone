def test_profile_contacts_and_chat_persist_for_the_account(client):
    client.post(
        "/api/auth/signup",
        json={"name": "Workspace User", "email": "workspace@example.com", "password": "Password@123"},
    )
    profile = client.patch(
        "/api/auth/me",
        json={"name": "Updated User", "phone": "+1 555 0100", "timezone": "Asia/Kolkata"},
    )
    assert profile.status_code == 200
    assert profile.json()["name"] == "Updated User"

    contact = client.post(
        "/api/workspace/contacts",
        json={"name": "Contact", "email": "contact@example.com"},
    )
    assert contact.status_code == 201
    assert client.get("/api/workspace/contacts").json()[0]["email"] == "contact@example.com"

    conversation = client.post(
        "/api/workspace/chats",
        json={"peer_name": "Contact", "peer_email": "contact@example.com"},
    )
    assert conversation.status_code == 201
    conversation_id = conversation.json()["id"]
    sent = client.post(
        f"/api/workspace/chats/{conversation_id}/messages",
        json={"text": "Persist this message"},
    )
    assert sent.status_code == 201
    history = client.get("/api/workspace/chats").json()
    assert history[0]["messages"][0]["text"] == "Persist this message"


def test_workspace_data_is_scoped_to_authenticated_user(client):
    client.post(
        "/api/auth/signup",
        json={"name": "First", "email": "first@example.com", "password": "Password@123"},
    )
    client.post("/api/workspace/contacts", json={"name": "Private", "email": "private@example.com"})
    client.post("/api/auth/logout")
    client.post(
        "/api/auth/signup",
        json={"name": "Second", "email": "second@example.com", "password": "Password@123"},
    )
    assert client.get("/api/workspace/contacts").json() == []
