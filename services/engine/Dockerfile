# Burhan Engine container (T2.01). Used by the private Hugging Face Space and any container host.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

# LightGBM needs the OpenMP runtime on Linux.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir uv

WORKDIR /app

# Dependencies first, so a code change does not reinstall them.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY burhan_engine ./burhan_engine
RUN uv sync --frozen --no-dev

# Hugging Face Spaces run the container as user 1000 and route traffic to port 7860.
RUN useradd --uid 1000 --create-home engine && chown -R engine /app
USER engine
EXPOSE 7860

CMD ["/app/.venv/bin/uvicorn", "burhan_engine.main:app", "--host", "0.0.0.0", "--port", "7860"]
