"""
config.py - Environment-driven settings for IntelliHire backend.
"""
from typing import Optional
from pydantic_settings import BaseSettings, SettingsConfigDict  # type: ignore


class Settings(BaseSettings):
    # Database
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/intellihire"

    # JWT
    JWT_SECRET: str = "CHANGE_ME_IN_PRODUCTION_supersecret_key_for_intellihire_local"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 60 * 24  # 24 hours

    # Ollama
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "llama3.1:8b"

    # Groq
    GROQ_API_KEY: Optional[str] = None
    GROQ_MODEL: str = "llama-3.3-70b-versatile"

    # Piston (code execution) - local or public
    PISTON_URL: str = "https://emkc.org/api/v2/piston"

    # CORS
    FRONTEND_ORIGIN: str = "http://localhost:8080"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
