FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git libglib2.0-0 libgomp1 libgl1 && rm -rf /var/lib/apt/lists/*
# CPU-only PyTorch keeps the service suitable for modest school servers.
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.2.2 torchvision==0.17.2
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Upstream repository is Apache-2.0 licensed; retain its LICENSE/NOTICE in the image.
RUN git clone --depth 1 https://github.com/minivision-ai/Silent-Face-Anti-Spoofing.git /opt/Silent-Face-Anti-Spoofing
COPY app.py .
EXPOSE 8000
CMD ["uvicorn","app:app","--host","0.0.0.0","--port","8000","--workers","1"]
