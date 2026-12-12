from fastapi import FastAPI

app = FastAPI(title="Zoom Clone API")


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}
