from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    APP_NAME: str = "vitaLis"
    ENV: str = "dev"
    FRONTEND_URL: str = "http://localhost:3000"

    DATABASE_URL: str

    # SMTP
    SMTP_HOST: str = ""
    SMTP_PORT: int = 2525
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    BREVO_API_KEY: SecretStr = SecretStr("")
    BREVO_FROM_EMAIL: str = ""

    # JWT
    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = 60
    AI_API_URL: str = ""
    AI_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    GOOGLE_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.8-flash"
    S3_ENDPOINT_URL: str = ""
    S3_REGION: str = ""
    S3_BUCKET_NAME: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: SecretStr = SecretStr("")
    RESTRICTED_STORAGE_BUCKET: str = ""
    RESTRICTED_STORAGE_ENDPOINT: str = ""
    RESTRICTED_STORAGE_REGION: str = ""
    RESTRICTED_STORAGE_ACCESS_KEY_ID: str = ""
    RESTRICTED_STORAGE_SECRET_ACCESS_KEY: SecretStr = SecretStr("")
    BLOCKED_OBJECT_RETENTION_DAYS: int = Field(default=7, ge=1)
    BLOCKED_OBJECT_DESTRUCTION_BATCH_SIZE: int = Field(default=20, ge=1, le=500)
    BLOCKED_DATA_PURGE_ENABLED: bool = True
    PRESCRIPTION_EMISSION_WINDOW_HOURS: int = 8
    PRESCRIPTION_MAX_SIZE_BYTES: int = 10 * 1024 * 1024
    HEALTH_DOCUMENT_MAX_SIZE_BYTES: int = 10 * 1024 * 1024
    SPONTANEOUS_CHAT_MAX_FILE_SIZE_BYTES: int = 10 * 1024 * 1024
    APPOINTMENT_CHAT_MAX_FILE_SIZE_BYTES: int = 10 * 1024 * 1024
    CHAT_MESSAGE_MAX_LENGTH: int = 2000
    CHAT_CONNECTION_IDLE_TIMEOUT_SECONDS: int = 60
    CHAT_RATE_LIMIT_MESSAGES: int = 10
    CHAT_RATE_LIMIT_WINDOW_SECONDS: int = 5
    DAILY_API_KEY: str = ""
    DAILY_TOKEN_TTL_SECONDS: int = 3600
    VIDEO_JOIN_EARLY_MINUTES: int = 10

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @model_validator(mode="after")
    def validate_s3_settings(self):
        fields = {
            "S3_ENDPOINT_URL": self.S3_ENDPOINT_URL,
            "S3_REGION": self.S3_REGION,
            "S3_BUCKET_NAME": self.S3_BUCKET_NAME,
            "S3_ACCESS_KEY_ID": self.S3_ACCESS_KEY_ID,
            "S3_SECRET_ACCESS_KEY": self.S3_SECRET_ACCESS_KEY.get_secret_value(),
        }
        configured = {name for name, value in fields.items() if value.strip()}
        if configured and len(configured) != len(fields):
            raise ValueError(f"Incomplete S3 configuration. Missing: {', '.join(sorted(fields.keys() - configured))}")
        restricted = (
            self.RESTRICTED_STORAGE_BUCKET,
            self.RESTRICTED_STORAGE_ENDPOINT,
            self.RESTRICTED_STORAGE_ACCESS_KEY_ID,
            self.RESTRICTED_STORAGE_SECRET_ACCESS_KEY.get_secret_value(),
        )
        if any(value.strip() for value in (*restricted, self.RESTRICTED_STORAGE_REGION)):
            if not self.S3_BUCKET_NAME or not all(value.strip() for value in restricted):
                raise ValueError("Incomplete active or restricted S3 configuration")
            if self.RESTRICTED_STORAGE_BUCKET == self.S3_BUCKET_NAME:
                raise ValueError("Restricted storage requires a separate private bucket")
            if self.RESTRICTED_STORAGE_ACCESS_KEY_ID == self.S3_ACCESS_KEY_ID:
                raise ValueError("Restricted storage requires separate credentials")
        return self


settings = Settings()
