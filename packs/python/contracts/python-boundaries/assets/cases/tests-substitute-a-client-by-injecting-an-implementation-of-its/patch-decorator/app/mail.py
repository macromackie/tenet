class SmtpMailer:
    def send(self, *, to: str, body: str) -> None:
        print(f"smtp {to} {body}")
