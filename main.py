
import os
from fastapi import FastAPI, HTTPException, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import (
    create_engine, Column, Integer, String,
    Float, Boolean, ForeignKey, Text, text, inspect
)
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from pydantic import BaseModel, Field
from typing import List, Optional
from contextlib import asynccontextmanager

# ---------------- DATABASE ----------------

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./restaurant.db")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql+psycopg://", 1)
elif DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

Base = declarative_base()


# ---------------- DATABASE MODELS ----------------

class Restaurant(Base):
    __tablename__ = "restaurants"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    slug = Column(String, unique=True, nullable=False)


class DiningTable(Base):
    __tablename__ = "dining_tables"

    id = Column(Integer, primary_key=True, index=True)
    restaurant_id = Column(Integer, ForeignKey("restaurants.id"))
    table_number = Column(Integer, nullable=False)


class MenuItem(Base):
    __tablename__ = "menu_items"

    id = Column(Integer, primary_key=True, index=True)
    restaurant_id = Column(Integer, ForeignKey("restaurants.id"))
    name = Column(String, nullable=False)
    category = Column(String, default="Food")
    description = Column(Text, default="")
    image_url = Column(Text, default="")
    price = Column(Float, nullable=False)
    available = Column(Boolean, default=True)


class Order(Base):
    __tablename__ = "orders"

    id = Column(Integer, primary_key=True, index=True)
    restaurant_id = Column(Integer, ForeignKey("restaurants.id"))
    table_number = Column(Integer, nullable=False)
    customer_note = Column(Text, default="")
    total = Column(Float, nullable=False)
    status = Column(String, default="pending")
    payment_status = Column(String, default="unpaid")
    bill_requested = Column(Boolean, default=False)

class OrderItem(Base):
    __tablename__ = "order_items"

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id"))
    menu_item_id = Column(Integer, nullable=False)
    item_name = Column(String, nullable=False)
    price = Column(Float, nullable=False)
    quantity = Column(Integer, nullable=False)


# ---------------- REQUEST SCHEMAS ----------------

class OrderLine(BaseModel):
    menu_item_id: int
    quantity: int = Field(gt=0, le=50)


class CreateOrder(BaseModel):
    table_number: int = Field(gt=0)
    customer_note: str = ""
    items: List[OrderLine]


class UpdateStatus(BaseModel):
    status: str

class CreateMenuItem(BaseModel):
    name: str = Field(min_length=1)
    category: str = "Food"
    description: str = ""
    price: float = Field(gt=0)
    image_url: str = ""


class UpdateMenuItem(BaseModel):
    available: Optional[bool] = None
    price: Optional[float] = Field(default=None, gt=0)
    image_url: Optional[str] = None

class UpdatePayment(BaseModel):
    payment_status: str


# ---------------- DATABASE CONNECTION ----------------

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ---------------- SAMPLE DATA ----------------

def seed_database():
    db = SessionLocal()

    try:
        restaurant = db.query(Restaurant).filter_by(
            slug="demo-cafe"
        ).first()

        if not restaurant:
            restaurant = Restaurant(
                name="Demo Cafe",
                slug="demo-cafe"
            )
            db.add(restaurant)
            db.flush()

            menu = [
                ("Veg Burger", "Fast Food", 99),
                ("Cheese Pizza", "Pizza", 199),
                ("French Fries", "Sides", 89),
                ("Cold Coffee", "Drinks", 79),
                ("Paneer Sandwich", "Snacks", 129)
            ]

            for name, category, price in menu:
                db.add(MenuItem(
                    restaurant_id=restaurant.id,
                    name=name,
                    category=category,
                    price=price
                ))

        existing_tables = {
            t.table_number
            for t in db.query(DiningTable).filter_by(
                restaurant_id=restaurant.id
            ).all()
        }
        for number in range(1, 21):
            if number not in existing_tables:
                db.add(DiningTable(
                    restaurant_id=restaurant.id,
                    table_number=number
                ))

        db.commit()

    finally:
        db.close()  


# ---------------- APPLICATION ----------------
def migrate_database():
    inspector = inspect(engine)
    order_cols = {col["name"] for col in inspector.get_columns("orders")}
    menu_cols = {col["name"] for col in inspector.get_columns("menu_items")}
    with engine.begin() as conn:
        if "payment_status" not in order_cols:
            conn.execute(text("ALTER TABLE orders ADD COLUMN payment_status VARCHAR DEFAULT 'unpaid'"))
        if "bill_requested" not in order_cols:
            conn.execute(text("ALTER TABLE orders ADD COLUMN bill_requested BOOLEAN DEFAULT FALSE"))
        if "image_url" not in menu_cols:
            conn.execute(text("ALTER TABLE menu_items ADD COLUMN image_url TEXT DEFAULT ''"))
        conn.commit()

@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    migrate_database()
    seed_database()
    yield


app = FastAPI(
    title="QR Restaurant OS API",
    description="Restaurant QR ordering backend",
    version="1.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"]
)


# ---------------- HOME ----------------

@app.get("/")
def home():
    return {
        "message": "QR Restaurant OS is running!",
        "restaurant": "Demo Cafe"
    }


# ---------------- RESTAURANT MENU ----------------

@app.get("/r/{slug}/menu")
def get_menu(slug: str, table: int, db: Session = Depends(get_db)):

    restaurant = db.query(Restaurant).filter_by(
        slug=slug
    ).first()

    if not restaurant:
        raise HTTPException(404, "Restaurant not found")

    dining_table = db.query(DiningTable).filter_by(
        restaurant_id=restaurant.id,
        table_number=table
    ).first()

    if not dining_table:
        raise HTTPException(404, "Invalid table")

    items = db.query(MenuItem).filter_by(
        restaurant_id=restaurant.id,
    ).all()

    return {
        "restaurant": restaurant.name,
        "slug": restaurant.slug,
        "table": table,
        "menu": [
            {
                "id": item.id,
                "name": item.name,
                "category": item.category,
                "description": item.description,
                "price": item.price,
                "available": item.available,
                "image_url": item.image_url or ""
            }
            for item in items
        ]
    }


# ---------------- PLACE CUSTOMER ORDER ----------------

@app.post("/r/{slug}/orders")
def place_order(
    slug: str,
    data: CreateOrder,
    db: Session = Depends(get_db)
):

    if not data.items:
        raise HTTPException(400, "Your cart is empty")

    restaurant = db.query(Restaurant).filter_by(
        slug=slug
    ).first()

    if not restaurant:
        raise HTTPException(404, "Restaurant not found")

    dining_table = db.query(DiningTable).filter_by(
        restaurant_id=restaurant.id,
        table_number=data.table_number
    ).first()

    if not dining_table:
        raise HTTPException(404, "Invalid table")

    # Calculate prices using database values.
    total = 0
    selected_items = []

    for line in data.items:

        item = db.query(MenuItem).filter_by(
            id=line.menu_item_id,
            restaurant_id=restaurant.id,
            available=True
        ).first()

        if not item:
            raise HTTPException(
                400,
                f"Menu item {line.menu_item_id} is unavailable"
            )

        total += item.price * line.quantity

        selected_items.append({
            "id": item.id,
            "name": item.name,
            "price": item.price,
            "quantity": line.quantity
        })

    new_order = Order(
        restaurant_id=restaurant.id,
        table_number=data.table_number,
        customer_note=data.customer_note,
        total=round(total, 2),
        status="pending"
    )

    db.add(new_order)
    db.flush()

    for item in selected_items:
        db.add(OrderItem(
            order_id=new_order.id,
            menu_item_id=item["id"],
            item_name=item["name"],
            price=item["price"],
            quantity=item["quantity"]
        ))

    db.commit()
    db.refresh(new_order)

    return {
        "message": "Order placed successfully!",
        "order_id": new_order.id,
        "table": new_order.table_number,
        "total": new_order.total,
        "status": new_order.status,
        "payment_status": new_order.payment_status,
        "bill_requested": bool(new_order.bill_requested),
    }

# ---------------- ADMIN AUTH ----------------

ADMIN_PIN = os.getenv("ADMIN_PIN", "1234")


def verify_admin(x_admin_pin: str = Header(default="")):
    if x_admin_pin != ADMIN_PIN:
        raise HTTPException(401, "Invalid or missing admin PIN")
# ---------------- KITCHEN: VIEW ORDERS ----------------

@app.get("/admin/{slug}/orders", dependencies=[Depends(verify_admin)])
def get_orders(slug: str, db: Session = Depends(get_db)):

    restaurant = db.query(Restaurant).filter_by(
        slug=slug
    ).first()

    if not restaurant:
        raise HTTPException(404, "Restaurant not found")

    orders = db.query(Order).filter_by(
        restaurant_id=restaurant.id
    ).order_by(Order.id.desc()).all()

    result = []

    for order in orders:

        items = db.query(OrderItem).filter_by(
            order_id=order.id
        ).all()

        result.append({
            "order_id": order.id,
            "table": order.table_number,
            "total": order.total,
            "status": order.status,
            "customer_note": order.customer_note,
            "payment_status": order.payment_status or "unpaid",
            "bill_requested": bool(order.bill_requested),
            "items": [
                {
                    "name": item.item_name,
                    "quantity": item.quantity,
                    "price": item.price
                }
                for item in items
            ]
        })

    return result


# ---------------- UPDATE ORDER STATUS ----------------

@app.patch("/admin/orders/{order_id}/status", dependencies=[Depends(verify_admin)])
def update_order_status(
    order_id: int,
    data: UpdateStatus,
    db: Session = Depends(get_db)
):

    allowed = [
        "pending",
        "accepted",
        "preparing",
        "ready",
        "completed",
        "cancelled"
    ]

    if data.status not in allowed:
        raise HTTPException(400, "Invalid order status")

    order = db.query(Order).filter_by(
        id=order_id
    ).first()

    if not order:
        raise HTTPException(404, "Order not found")

    order.status = data.status
    db.commit()

    return {
        "message": "Order status updated",
        "order_id": order.id,
        "status": order.status
    }


# ---------------- CUSTOMER: TRACK ORDER ----------------

@app.get("/r/{slug}/orders/{order_id}")
def track_order(slug: str, order_id: int, db: Session = Depends(get_db)):

    restaurant = db.query(Restaurant).filter_by(
        slug=slug
    ).first()

    if not restaurant:
        raise HTTPException(404, "Restaurant not found")

    order = db.query(Order).filter_by(
        id=order_id,
        restaurant_id=restaurant.id
    ).first()

    if not order:
        raise HTTPException(404, "Order not found")

    items = db.query(OrderItem).filter_by(
        order_id=order.id
    ).all()

    return {
        "order_id": order.id,
        "table": order.table_number,
        "total": order.total,
        "status": order.status,
        "customer_note": order.customer_note,
        "payment_status": order.payment_status or "unpaid",
        "bill_requested": bool(order.bill_requested),
        "items": [
            {
                "name": item.item_name,
                "quantity": item.quantity,
                "price": item.price
            }
            for item in items
        ]
    }


# ---------------- ADMIN: MANAGE MENU ----------------

@app.get("/admin/{slug}/menu", dependencies=[Depends(verify_admin)])
def admin_get_menu(slug: str, db: Session = Depends(get_db)):
    restaurant = db.query(Restaurant).filter_by(slug=slug).first()
    if not restaurant:
        raise HTTPException(404, "Restaurant not found")

    items = db.query(MenuItem).filter_by(restaurant_id=restaurant.id).all()
    return [
        {
            "id": item.id,
            "name": item.name,
            "category": item.category,
            "description": item.description,
            "price": item.price,
            "available": item.available,
            "image_url": item.image_url or ""
        }
        for item in items
    ]


@app.post("/admin/{slug}/menu", dependencies=[Depends(verify_admin)])
def admin_add_menu_item(
    slug: str,
    data: CreateMenuItem,
    db: Session = Depends(get_db)
):
    restaurant = db.query(Restaurant).filter_by(slug=slug).first()
    if not restaurant:
        raise HTTPException(404, "Restaurant not found")

    item = MenuItem(
        restaurant_id=restaurant.id,
        name=data.name.strip(),
        category=data.category.strip() or "Food",
        description=data.description.strip(),
        image_url=data.image_url,
        price=round(data.price, 2),
        available=True
    )
    db.add(item)
    db.commit()
    db.refresh(item)

    return {
        "id": item.id,
        "name": item.name,
        "category": item.category,
        "description": item.description,
        "price": item.price,
        "available": item.available,
        "image_url": item.image_url or ""
    }


@app.patch("/admin/menu/{item_id}", dependencies=[Depends(verify_admin)])
def admin_update_menu_item(
    item_id: int,
    data: UpdateMenuItem,
    db: Session = Depends(get_db)
):
    item = db.query(MenuItem).filter_by(id=item_id).first()
    if not item:
        raise HTTPException(404, "Menu item not found")

    if data.available is not None:
        item.available = data.available
    if data.price is not None:
        item.price = round(data.price, 2)
    if data.image_url is not None:
        item.image_url = data.image_url

    db.commit()
    db.refresh(item)

    return {
        "id": item.id,
        "name": item.name,
        "category": item.category,
        "description": item.description,
        "price": item.price,
        "available": item.available,
        "image_url": item.image_url or ""
    }
# ---------------- BILLING & PAYMENT ----------------

@app.post("/r/{slug}/orders/{order_id}/request-bill")
def request_bill(slug: str, order_id: int, db: Session = Depends(get_db)):
    restaurant = db.query(Restaurant).filter_by(slug=slug).first()
    if not restaurant:
        raise HTTPException(404, "Restaurant not found")

    order = db.query(Order).filter_by(
        id=order_id,
        restaurant_id=restaurant.id
    ).first()
    if not order:
        raise HTTPException(404, "Order not found")

    order.bill_requested = True
    db.commit()

    return {
        "message": "Bill requested",
        "order_id": order.id,
        "bill_requested": True
    }


@app.patch("/admin/orders/{order_id}/payment", dependencies=[Depends(verify_admin)])
def update_payment_status(
    order_id: int,
    data: UpdatePayment,
    db: Session = Depends(get_db)
):
    if data.payment_status not in ("unpaid", "paid"):
        raise HTTPException(400, "Invalid payment status")

    order = db.query(Order).filter_by(id=order_id).first()
    if not order:
        raise HTTPException(404, "Order not found")

    order.payment_status = data.payment_status
    if data.payment_status == "paid":
        order.bill_requested = False
    db.commit()

    return {
        "message": "Payment status updated",
        "order_id": order.id,
        "payment_status": order.payment_status,
        "bill_requested": bool(order.bill_requested)
    }


@app.delete("/admin/{slug}/orders/completed", dependencies=[Depends(verify_admin)])
def clear_completed_orders(slug: str, db: Session = Depends(get_db)):
    restaurant = db.query(Restaurant).filter_by(slug=slug).first()
    if not restaurant:
        raise HTTPException(404, "Restaurant not found")

    done_orders = db.query(Order).filter(
        Order.restaurant_id == restaurant.id,
        Order.status.in_(["completed", "cancelled"])
    ).all()

    done_ids = [o.id for o in done_orders]
    if done_ids:
        db.query(OrderItem).filter(
            OrderItem.order_id.in_(done_ids)
        ).delete(synchronize_session=False)
        db.query(Order).filter(
            Order.id.in_(done_ids)
        ).delete(synchronize_session=False)
        db.commit()

    return {"deleted": len(done_ids)}
    

ALLOW_DEMO_PAYMENT = os.getenv("ALLOW_DEMO_PAYMENT", "true").lower() == "true"


@app.post("/r/{slug}/orders/{order_id}/demo-pay")
def demo_pay_order(slug: str, order_id: int, db: Session = Depends(get_db)):
    if not ALLOW_DEMO_PAYMENT:
        raise HTTPException(403, "Demo payments are disabled")

    restaurant = db.query(Restaurant).filter_by(slug=slug).first()
    if not restaurant:
        raise HTTPException(404, "Restaurant not found")

    order = db.query(Order).filter_by(
        id=order_id,
        restaurant_id=restaurant.id
    ).first()
    if not order:
        raise HTTPException(404, "Order not found")

    order.payment_status = "paid"
    order.bill_requested = False
    db.commit()

    return {
        "message": "Payment successful",
        "order_id": order.id,
        "payment_status": "paid",
        "bill_requested": False
    }