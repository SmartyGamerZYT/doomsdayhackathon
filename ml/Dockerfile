FROM python:3.11-slim
WORKDIR /app
COPY ml/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY ml/service.py ./service.py
COPY ml/artifacts/ ./artifacts/
ENV MODEL_PATH=/app/artifacts/parasight_cnn.pth
EXPOSE 8000
CMD ["uvicorn", "service:app", "--host", "0.0.0.0", "--port", "8000"]
