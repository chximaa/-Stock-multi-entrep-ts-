import re
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Input(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, str_min_length=1, str_max_length=200
    )


class Login(Input):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str


class Account(Login):
    name: str
    password: str = Field(min_length=10)
    role: Literal["admin", "manager"]


class Access(Input):
    role: Literal["admin", "manager"]
    active: bool


class Warehouse(Input):
    name: str
    code: str = Field(pattern=r"^[A-Z0-9-]{2,12}$")
    city: str
    capacity: int = Field(gt=0, le=1000000000)


class Category(Input):
    name: str


class Supplier(Category):
    city: str
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    phone: str


class Product(Category):
    sku: str
    category: UUID
    supplier: UUID
    description: str = Field(default="", min_length=0, max_length=2000)
    attributes: dict = {}
    supplier_info: dict = {}
    price: float = Field(ge=0, le=1e8, allow_inf_nan=False)
    minimum: int = Field(ge=0)
    maximum: int = Field(gt=0, le=1000000000)
    threshold: int
    reorder: int = Field(gt=0, le=1000000000)

    @model_validator(mode="after")
    def policy(self):
        if not self.minimum <= self.threshold <= self.maximum or self.threshold < 1:
            raise ValueError("Require minimum ≤ threshold ≤ maximum and threshold ≥ 1")

        def validate(obj, depth=0):
            if depth > 10:
                raise ValueError("Attributes are nested too deeply")
            if isinstance(obj, dict):
                for key, value in obj.items():
                    if not re.fullmatch(r"[\w -]+", key):
                        raise ValueError("Invalid attribute key")
                    validate(value, depth + 1)
            if isinstance(obj, list):
                for value in obj:
                    validate(value, depth + 1)

        validate(self.attributes)
        validate(self.supplier_info)
        return self


class Item(Input):
    product: UUID
    quantity: int = Field(gt=0, le=100000000)


class Adjustment(Item):
    id: UUID
    warehouse: UUID
    reason: Literal["incoming", "outgoing"]


class Draft(Input):
    id: UUID
    items: list[Item] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def unique(self):
        if len({i.product for i in self.items}) != len(self.items):
            raise ValueError("Combine duplicate product lines")
        return self


class Transfer(Draft):
    source: UUID
    destination: UUID


class Order(Draft):
    warehouse: UUID
    customer: str


class Request(Input):
    id: UUID
    warehouse: UUID
    product: UUID
