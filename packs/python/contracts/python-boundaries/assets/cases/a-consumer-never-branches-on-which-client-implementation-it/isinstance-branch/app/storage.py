from abc import ABC, abstractmethod


class Storage(ABC):
    @abstractmethod
    def read(self, *, key: str) -> bytes: ...


class LocalStorage(Storage):
    def read(self, *, key: str) -> bytes:
        return b"local"


class S3Storage(Storage):
    def read(self, *, key: str) -> bytes:
        return b"s3"
