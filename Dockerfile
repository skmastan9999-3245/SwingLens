FROM eclipse-temurin:21-jdk AS jdk
FROM python:3.12-slim
COPY --from=jdk /opt/java/openjdk /opt/java/openjdk
ENV JAVA_HOME=/opt/java/openjdk PATH="/opt/java/openjdk/bin:${PATH}" SWING_CONTAINER=1
WORKDIR /swing/runner
COPY runner/requirements*.txt ./
RUN pip install --no-cache-dir -r requirements-stack.txt -r requirements-fyers.txt
COPY public/ /swing/public/
COPY app/screen.html /swing/app/screen.html
COPY runner/ ./
CMD ["python","launch.py","--no-open"]
