import { Hono } from "hono";
import { cors } from "hono/cors";
import { neon } from "@neondatabase/serverless";

const app = new Hono();

app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["*"],
    credentials: false,
  })
);

function getSql(env) {
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL secret is not configured");
  }
  return neon(env.DATABASE_URL);
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function verifyAdmin(c) {
  const expected = c.env.ADMIN_PIN || "1234";
  const provided = c.req.header("x-admin-pin") || "";
  if (provided !== expected) {
    return c.json({ detail: "Invalid or missing admin PIN" }, 401);
  }
  return null;
}

function formatMenuItem(item) {
  return {
    id: Number(item.id),
    name: item.name,
    category: item.category || "Food",
    description: item.description || "",
    price: Number(item.price),
    available: Boolean(item.available),
    image_url: item.image_url || "",
  };
}

// ---------------- HOME ----------------

app.get("/", (c) => {
  return c.json({
    message: "QR Restaurant OS is running!",
    restaurant: "Demo Cafe",
  });
});

// ---------------- RESTAURANT MENU ----------------

app.get("/r/:slug/menu", async (c) => {
  const slug = c.req.param("slug");
  const tableParam = c.req.query("table");
  const table = Number.parseInt(tableParam ?? "", 10);

  if (!Number.isFinite(table) || String(table) !== String(tableParam).trim()) {
    return c.json({ detail: "Invalid table parameter" }, 400);
  }

  const sql = getSql(c.env);

  const [restaurant] = await sql`
    SELECT id, name, slug FROM restaurants WHERE slug = ${slug} LIMIT 1
  `;
  if (!restaurant) {
    return c.json({ detail: "Restaurant not found" }, 404);
  }

  const [diningTable] = await sql`
    SELECT id FROM dining_tables
    WHERE restaurant_id = ${restaurant.id} AND table_number = ${table}
    LIMIT 1
  `;
  if (!diningTable) {
    return c.json({ detail: "Invalid table" }, 404);
  }

  const items = await sql`
    SELECT id, name, category, description, price, available, image_url
    FROM menu_items
    WHERE restaurant_id = ${restaurant.id}
    ORDER BY id ASC
  `;

  return c.json({
    restaurant: restaurant.name,
    slug: restaurant.slug,
    table,
    menu: items.map(formatMenuItem),
  });
});

// ---------------- PLACE CUSTOMER ORDER ----------------

app.post("/r/:slug/orders", async (c) => {
  const slug = c.req.param("slug");
  let data;
  try {
    data = await c.req.json();
  } catch {
    return c.json({ detail: "Invalid JSON body" }, 400);
  }

  const tableNumber = Number(data?.table_number);
  const customerNote = typeof data?.customer_note === "string" ? data.customer_note : "";
  const lines = Array.isArray(data?.items) ? data.items : [];

  if (!Number.isInteger(tableNumber) || tableNumber <= 0) {
    return c.json({ detail: "Invalid table number" }, 400);
  }
  if (lines.length === 0) {
    return c.json({ detail: "Your cart is empty" }, 400);
  }

  for (const line of lines) {
    const qty = Number(line?.quantity);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 50) {
      return c.json({ detail: "Quantity must be between 1 and 50" }, 400);
    }
  }

  const sql = getSql(c.env);

  const [restaurant] = await sql`
    SELECT id FROM restaurants WHERE slug = ${slug} LIMIT 1
  `;
  if (!restaurant) {
    return c.json({ detail: "Restaurant not found" }, 404);
  }

  const [diningTable] = await sql`
    SELECT id FROM dining_tables
    WHERE restaurant_id = ${restaurant.id} AND table_number = ${tableNumber}
    LIMIT 1
  `;
  if (!diningTable) {
    return c.json({ detail: "Invalid table" }, 404);
  }

  let total = 0;
  const selectedItems = [];

  for (const line of lines) {
    const menuItemId = Number(line.menu_item_id);
    const quantity = Number(line.quantity);

    const [item] = await sql`
      SELECT id, name, price FROM menu_items
      WHERE id = ${menuItemId}
        AND restaurant_id = ${restaurant.id}
        AND available = TRUE
      LIMIT 1
    `;
    if (!item) {
      return c.json({ detail: `Menu item ${menuItemId} is unavailable` }, 400);
    }

    const price = Number(item.price);
    total += price * quantity;
    selectedItems.push({
      id: Number(item.id),
      name: item.name,
      price,
      quantity,
    });
  }

  const roundedTotal = round2(total);

  const [newOrder] = await sql`
    INSERT INTO orders (restaurant_id, table_number, customer_note, total, status, payment_status, bill_requested)
    VALUES (${restaurant.id}, ${tableNumber}, ${customerNote}, ${roundedTotal}, 'pending', 'unpaid', FALSE)
    RETURNING id, table_number, total, status, payment_status, bill_requested
  `;

  for (const item of selectedItems) {
    await sql`
      INSERT INTO order_items (order_id, menu_item_id, item_name, price, quantity)
      VALUES (${newOrder.id}, ${item.id}, ${item.name}, ${item.price}, ${item.quantity})
    `;
  }

  return c.json({
    message: "Order placed successfully!",
    order_id: Number(newOrder.id),
    table: Number(newOrder.table_number),
    total: Number(newOrder.total),
    status: newOrder.status,
    payment_status: newOrder.payment_status || "unpaid",
    bill_requested: Boolean(newOrder.bill_requested),
  });
});

// ---------------- KITCHEN: VIEW ORDERS ----------------

app.get("/admin/:slug/orders", async (c) => {
  const authError = verifyAdmin(c);
  if (authError) return authError;

  const slug = c.req.param("slug");
  const sql = getSql(c.env);

  const [restaurant] = await sql`
    SELECT id FROM restaurants WHERE slug = ${slug} LIMIT 1
  `;
  if (!restaurant) {
    return c.json({ detail: "Restaurant not found" }, 404);
  }

  const orders = await sql`
    SELECT id, table_number, total, status, customer_note, payment_status, bill_requested
    FROM orders
    WHERE restaurant_id = ${restaurant.id}
    ORDER BY id DESC
  `;

  if (orders.length === 0) {
    return c.json([]);
  }

  const orderIds = orders.map((o) => Number(o.id));
  const allItems = await sql`
    SELECT order_id, item_name, quantity, price
    FROM order_items
    WHERE order_id = ANY(${orderIds}::int[])
    ORDER BY id ASC
  `;

  const itemsByOrder = new Map();
  for (const item of allItems) {
    const oid = Number(item.order_id);
    if (!itemsByOrder.has(oid)) itemsByOrder.set(oid, []);
    itemsByOrder.get(oid).push({
      name: item.item_name,
      quantity: Number(item.quantity),
      price: Number(item.price),
    });
  }

  return c.json(
    orders.map((order) => ({
      order_id: Number(order.id),
      table: Number(order.table_number),
      total: Number(order.total),
      status: order.status,
      customer_note: order.customer_note || "",
      payment_status: order.payment_status || "unpaid",
      bill_requested: Boolean(order.bill_requested),
      items: itemsByOrder.get(Number(order.id)) || [],
    }))
  );
});

// ---------------- UPDATE ORDER STATUS ----------------

app.patch("/admin/orders/:order_id/status", async (c) => {
  const authError = verifyAdmin(c);
  if (authError) return authError;

  const orderId = Number.parseInt(c.req.param("order_id"), 10);
  const data = await c.req.json().catch(() => ({}));
  const allowed = ["pending", "accepted", "preparing", "ready", "completed", "cancelled"];

  if (!allowed.includes(data?.status)) {
    return c.json({ detail: "Invalid order status" }, 400);
  }

  const sql = getSql(c.env);
  const [updated] = await sql`
    UPDATE orders SET status = ${data.status}
    WHERE id = ${orderId}
    RETURNING id, status
  `;
  if (!updated) {
    return c.json({ detail: "Order not found" }, 404);
  }

  return c.json({
    message: "Order status updated",
    order_id: Number(updated.id),
    status: updated.status,
  });
});

// ---------------- CUSTOMER: TRACK ORDER ----------------

app.get("/r/:slug/orders/:order_id", async (c) => {
  const slug = c.req.param("slug");
  const orderId = Number.parseInt(c.req.param("order_id"), 10);
  const sql = getSql(c.env);

  const [restaurant] = await sql`
    SELECT id FROM restaurants WHERE slug = ${slug} LIMIT 1
  `;
  if (!restaurant) {
    return c.json({ detail: "Restaurant not found" }, 404);
  }

  const [order] = await sql`
    SELECT id, table_number, total, status, customer_note, payment_status, bill_requested
    FROM orders
    WHERE id = ${orderId} AND restaurant_id = ${restaurant.id}
    LIMIT 1
  `;
  if (!order) {
    return c.json({ detail: "Order not found" }, 404);
  }

  const items = await sql`
    SELECT item_name, quantity, price
    FROM order_items
    WHERE order_id = ${order.id}
    ORDER BY id ASC
  `;

  return c.json({
    order_id: Number(order.id),
    table: Number(order.table_number),
    total: Number(order.total),
    status: order.status,
    customer_note: order.customer_note || "",
    payment_status: order.payment_status || "unpaid",
    bill_requested: Boolean(order.bill_requested),
    items: items.map((item) => ({
      name: item.item_name,
      quantity: Number(item.quantity),
      price: Number(item.price),
    })),
  });
});

// ---------------- ADMIN: MANAGE MENU ----------------

app.get("/admin/:slug/menu", async (c) => {
  const authError = verifyAdmin(c);
  if (authError) return authError;

  const slug = c.req.param("slug");
  const sql = getSql(c.env);

  const [restaurant] = await sql`
    SELECT id FROM restaurants WHERE slug = ${slug} LIMIT 1
  `;
  if (!restaurant) {
    return c.json({ detail: "Restaurant not found" }, 404);
  }

  const items = await sql`
    SELECT id, name, category, description, price, available, image_url
    FROM menu_items
    WHERE restaurant_id = ${restaurant.id}
    ORDER BY id ASC
  `;

  return c.json(items.map(formatMenuItem));
});

app.post("/admin/:slug/menu", async (c) => {
  const authError = verifyAdmin(c);
  if (authError) return authError;

  const slug = c.req.param("slug");
  const data = await c.req.json().catch(() => ({}));
  const name = typeof data?.name === "string" ? data.name.trim() : "";
  const category = typeof data?.category === "string" ? data.category.trim() || "Food" : "Food";
  const description = typeof data?.description === "string" ? data.description.trim() : "";
  const imageUrl = typeof data?.image_url === "string" ? data.image_url : "";
  const price = Number(data?.price);

  if (!name) {
    return c.json({ detail: "Item name is required" }, 400);
  }
  if (!Number.isFinite(price) || price <= 0) {
    return c.json({ detail: "Price must be greater than 0" }, 400);
  }

  const sql = getSql(c.env);

  const [restaurant] = await sql`
    SELECT id FROM restaurants WHERE slug = ${slug} LIMIT 1
  `;
  if (!restaurant) {
    return c.json({ detail: "Restaurant not found" }, 404);
  }

  const [item] = await sql`
    INSERT INTO menu_items (restaurant_id, name, category, description, image_url, price, available)
    VALUES (${restaurant.id}, ${name}, ${category}, ${description}, ${imageUrl}, ${round2(price)}, TRUE)
    RETURNING id, name, category, description, price, available, image_url
  `;

  return c.json(formatMenuItem(item));
});

app.patch("/admin/menu/:item_id", async (c) => {
  const authError = verifyAdmin(c);
  if (authError) return authError;

  const itemId = Number.parseInt(c.req.param("item_id"), 10);
  const data = await c.req.json().catch(() => ({}));
  const sql = getSql(c.env);

  const [existing] = await sql`
    SELECT id, name, category, description, price, available, image_url
    FROM menu_items
    WHERE id = ${itemId}
    LIMIT 1
  `;
  if (!existing) {
    return c.json({ detail: "Menu item not found" }, 404);
  }

  const available =
    typeof data?.available === "boolean" ? data.available : Boolean(existing.available);
  let price = Number(existing.price);
  if (data?.price !== undefined && data?.price !== null) {
    const parsedPrice = Number(data.price);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      return c.json({ detail: "Price must be greater than 0" }, 400);
    }
    price = round2(parsedPrice);
  }
  const imageUrl =
    typeof data?.image_url === "string" ? data.image_url : existing.image_url || "";

  const [updated] = await sql`
    UPDATE menu_items
    SET available = ${available}, price = ${price}, image_url = ${imageUrl}
    WHERE id = ${itemId}
    RETURNING id, name, category, description, price, available, image_url
  `;

  return c.json(formatMenuItem(updated));
});

// ---------------- BILLING & PAYMENT ----------------

app.post("/r/:slug/orders/:order_id/request-bill", async (c) => {
  const slug = c.req.param("slug");
  const orderId = Number.parseInt(c.req.param("order_id"), 10);
  const sql = getSql(c.env);

  const [restaurant] = await sql`
    SELECT id FROM restaurants WHERE slug = ${slug} LIMIT 1
  `;
  if (!restaurant) {
    return c.json({ detail: "Restaurant not found" }, 404);
  }

  const [updated] = await sql`
    UPDATE orders
    SET bill_requested = TRUE
    WHERE id = ${orderId} AND restaurant_id = ${restaurant.id}
    RETURNING id
  `;
  if (!updated) {
    return c.json({ detail: "Order not found" }, 404);
  }

  return c.json({
    message: "Bill requested",
    order_id: Number(updated.id),
    bill_requested: true,
  });
});

app.patch("/admin/orders/:order_id/payment", async (c) => {
  const authError = verifyAdmin(c);
  if (authError) return authError;

  const orderId = Number.parseInt(c.req.param("order_id"), 10);
  const data = await c.req.json().catch(() => ({}));

  if (data?.payment_status !== "unpaid" && data?.payment_status !== "paid") {
    return c.json({ detail: "Invalid payment status" }, 400);
  }

  const sql = getSql(c.env);
  const clearBill = data.payment_status === "paid";

  const [updated] = clearBill
    ? await sql`
        UPDATE orders
        SET payment_status = ${data.payment_status}, bill_requested = FALSE
        WHERE id = ${orderId}
        RETURNING id, payment_status, bill_requested
      `
    : await sql`
        UPDATE orders
        SET payment_status = ${data.payment_status}
        WHERE id = ${orderId}
        RETURNING id, payment_status, bill_requested
      `;

  if (!updated) {
    return c.json({ detail: "Order not found" }, 404);
  }

  return c.json({
    message: "Payment status updated",
    order_id: Number(updated.id),
    payment_status: updated.payment_status,
    bill_requested: Boolean(updated.bill_requested),
  });
});

app.delete("/admin/:slug/orders/completed", async (c) => {
  const authError = verifyAdmin(c);
  if (authError) return authError;

  const slug = c.req.param("slug");
  const sql = getSql(c.env);

  const [restaurant] = await sql`
    SELECT id FROM restaurants WHERE slug = ${slug} LIMIT 1
  `;
  if (!restaurant) {
    return c.json({ detail: "Restaurant not found" }, 404);
  }

  const doneOrders = await sql`
    SELECT id FROM orders
    WHERE restaurant_id = ${restaurant.id}
      AND status IN ('completed', 'cancelled')
  `;
  const doneIds = doneOrders.map((o) => Number(o.id));

  if (doneIds.length > 0) {
    await sql`
      DELETE FROM order_items WHERE order_id = ANY(${doneIds}::int[])
    `;
    await sql`
      DELETE FROM orders WHERE id = ANY(${doneIds}::int[])
    `;
  }

  return c.json({ deleted: doneIds.length });
});

app.post("/r/:slug/orders/:order_id/demo-pay", async (c) => {
  const allowDemo = String(c.env.ALLOW_DEMO_PAYMENT ?? "true").toLowerCase() === "true";
  if (!allowDemo) {
    return c.json({ detail: "Demo payments are disabled" }, 403);
  }

  const slug = c.req.param("slug");
  const orderId = Number.parseInt(c.req.param("order_id"), 10);
  const sql = getSql(c.env);

  const [restaurant] = await sql`
    SELECT id FROM restaurants WHERE slug = ${slug} LIMIT 1
  `;
  if (!restaurant) {
    return c.json({ detail: "Restaurant not found" }, 404);
  }

  const [updated] = await sql`
    UPDATE orders
    SET payment_status = 'paid', bill_requested = FALSE
    WHERE id = ${orderId} AND restaurant_id = ${restaurant.id}
    RETURNING id
  `;
  if (!updated) {
    return c.json({ detail: "Order not found" }, 404);
  }

  return c.json({
    message: "Payment successful",
    order_id: Number(updated.id),
    payment_status: "paid",
    bill_requested: false,
  });
});

app.onError((err, c) => {
  console.error("Worker error:", err?.message || err);
  return c.json({ detail: "Internal server error" }, 500);
});

export default app;
