FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY dependencies.txt ./
RUN pip install --no-cache-dir -r dependencies.txt

COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app

EXPOSE 8000

CMD ["sh", "-ec", "alembic upgrade head; if [ \"${SEED_DEMO_DATA:-false}\" = true ]; then python -m app.scripts.seed_users; fi; exec uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-8000}\""]
