FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive

# Install real open-source EDA tools + Python
RUN apt-get update && apt-get install -y --no-install-recommends \
    iverilog \
    verilator \
    make \
    g++ \
    python3 \
    python3-dev \
    libpython3.12 \
    python3-pip \
    python3-venv \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Install Verible static Linux binary (parser + style linter)
ARG VERIBLE_VER=v0.0-4318-g18044dc8
RUN curl -fsSL "https://github.com/chipsalliance/verible/releases/download/${VERIBLE_VER}/verible-${VERIBLE_VER}-linux-static-x86_64.tar.gz" \
    -o /tmp/verible.tar.gz \
    && mkdir -p /opt/verible \
    && tar -xzf /tmp/verible.tar.gz -C /opt/verible --strip-components=1 \
    && chmod -R a+rX /opt/verible && ln -s /opt/verible/bin/* /usr/local/bin/ \
    && rm /tmp/verible.tar.gz

# Install cocotb, pytest, and vcdvcd inside an isolated venv
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
RUN pip install --no-cache-dir cocotb pytest vcdvcd

# Create unprivileged user for security
RUN useradd -m runner
WORKDIR /workspace
RUN chown runner:runner /workspace
USER runner

CMD ["bash"]