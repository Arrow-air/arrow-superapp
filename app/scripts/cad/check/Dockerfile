FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
WORKDIR /service
# The deploy copies scripts/cad/solidcraft.json (the SolidCraft pin) next to verify.py.
COPY solidcraft.json verify.py ./
RUN python -B verify.py install /store
COPY server.py .
USER 65534:65534
EXPOSE 8083
HEALTHCHECK --interval=30s --timeout=8s --start-period=20s --retries=4 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8083/healthz',timeout=7)"
CMD ["python","-B","server.py"]
