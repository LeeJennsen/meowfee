"""Domain errors. Services raise these; the API layer turns them into HTTP responses."""


class AppError(Exception):
    status = 400

    def __init__(self, detail: str, field: str | None = None) -> None:
        super().__init__(detail)
        self.detail = detail
        # The request field this is about ("username", "password", …), so a form can
        # show the message under that exact input. None: about the request as a whole.
        self.field = field


class BadRequest(AppError):
    status = 400


class Unauthorized(AppError):
    status = 401


class Forbidden(AppError):
    status = 403


class NotFound(AppError):
    status = 404


class Conflict(AppError):
    status = 409


class TooLarge(AppError):
    status = 413


class Unsupported(AppError):
    status = 415


class TooMany(AppError):
    status = 429


class Gone(AppError):
    status = 410
