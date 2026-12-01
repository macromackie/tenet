from abc import ABC, abstractmethod


class Storage(ABC):
    @abstractmethod
    def url_for(self, *, key: str) -> str: ...


class LocalStorage(Storage):
    def url_for(self, *, key: str) -> str:
        return f"file:///data/{key}"


class S3Storage(Storage):
    def url_for(self, *, key: str) -> str:
        return f"https://bucket.example.test/{key}?signed=1"
