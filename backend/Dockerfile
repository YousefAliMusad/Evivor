FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    EVIVOR_ENV=production \
    DATABASE_URL=sqlite:////data/evivor.db \
    PORT=5000

WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY evivor_api ./evivor_api
COPY wsgi.py serve.py ./

RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 5000

CMD ["python", "serve.py"]
