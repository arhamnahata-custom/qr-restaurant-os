import { useEffect, useRef, useState } from "react";

const API = import.meta.env.VITE_API_URL || `http://${window.location.hostname}:8000`;
const RESTAURANT = "demo-cafe";
const PIN_STORAGE_KEY = "urban_bites_admin_pin";

// Next step for each status. Completed and cancelled orders have none.
const NEXT = {
  pending: { status: "accepted", label: "Accept order" },
  accepted: { status: "preparing", label: "Start preparing" },
  preparing: { status: "ready", label: "Mark ready" },
  ready: { status: "completed", label: "Complete order" }
};

const ACTIVE_STATUSES = ["pending", "accepted", "preparing", "ready"];

function playNewOrderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    [587.33, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.18, ctx.currentTime + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.14);
      osc.stop(ctx.currentTime + i * 0.14 + 0.26);
    });
  } catch {
    // Ignore if browser blocks audio
  }
}

function resizeImageToDataUrl(file, maxWidth = 600) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.75));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const styles = {
  page: { maxWidth: 960, margin: "0 auto", padding: 24, textAlign: "left" },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
    marginBottom: 16
  },
  headerActions: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" },
  summaryBar: {
    display: "flex",
    gap: 16,
    flexWrap: "wrap",
    padding: 12,
    border: "1px solid #ccc",
    borderRadius: 10,
    marginBottom: 16
  },
  loginCard: {
    maxWidth: 360,
    margin: "60px auto",
    border: "1px solid #999",
    borderRadius: 10,
    padding: 24
  },
  tabs: { display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" },
  grid: {
    display: "grid",
    gap: 16,
    gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))"
  },
  card: { border: "1px solid #999", borderRadius: 10, padding: 16 },
  pendingCard: {
    border: "2px solid #d97706",
    background: "#fffbeb",
    borderRadius: 10,
    padding: 16
  },
  formCard: {
    border: "1px solid #999",
    borderRadius: 10,
    padding: 16,
    marginBottom: 20,
    display: "grid",
    gap: 10,
    maxWidth: 420
  },
  row: { display: "flex", justifyContent: "space-between", gap: 12 },
  thumb: {
    width: "100%",
    height: 140,
    objectFit: "cover",
    borderRadius: 8,
    marginBottom: 10
  }
};

function Admin() {
  const [pin, setPin] = useState(() => sessionStorage.getItem(PIN_STORAGE_KEY) || "");
  const [pinInput, setPinInput] = useState("");
  const [authError, setAuthError] = useState("");
  const [section, setSection] = useState("orders");
  const [orders, setOrders] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [filter, setFilter] = useState("active");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [soundOn, setSoundOn] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const seenOrderIds = useRef(null);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  // New menu item form state
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("Food");
  const [newPrice, setNewPrice] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newImage, setNewImage] = useState("");

  useEffect(() => {
    if (!pin) return;

    let cancelled = false;
    setLoading(true);

    async function loadOrders() {
      try {
        const res = await fetch(`${API}/admin/${RESTAURANT}/orders`, {
          headers: { "X-Admin-Pin": pin }
        });
        if (res.status === 401) {
          if (!cancelled) {
            sessionStorage.removeItem(PIN_STORAGE_KEY);
            setPin("");
            setAuthError("Invalid admin PIN. Please try again.");
          }
          return;
        }
        if (!res.ok) throw new Error("Request failed");
        const data = await res.json();
        if (!cancelled) {
          const incomingIds = new Set(data.map(o => o.order_id));
          if (seenOrderIds.current !== null && soundOnRef.current) {
            const hasNewPending = data.some(
              o => o.status === "pending" && !seenOrderIds.current.has(o.order_id)
            );
            if (hasNewPending) playNewOrderChime();
          }
          seenOrderIds.current = incomingIds;
          setOrders(data);
          setError("");
          setAuthError("");
        }
      } catch {
        if (!cancelled) {
          setError("Could not load orders. Check that the backend is running.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    async function loadMenu() {
      try {
        const res = await fetch(`${API}/admin/${RESTAURANT}/menu`, {
          headers: { "X-Admin-Pin": pin }
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setMenuItems(data);
      } catch {
        // Ignore transient menu load error
      }
    }

    loadOrders();
    loadMenu();
    const timer = setInterval(loadOrders, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pin]);

  function handleLogin(e) {
    e.preventDefault();
    if (!pinInput.trim()) return;
    sessionStorage.setItem(PIN_STORAGE_KEY, pinInput.trim());
    setPin(pinInput.trim());
    setPinInput("");
    setAuthError("");
  }

  function handleLogout() {
    sessionStorage.removeItem(PIN_STORAGE_KEY);
    seenOrderIds.current = null;
    setPin("");
    setOrders([]);
    setMenuItems([]);
  }

  async function updateStatus(orderId, status) {
    try {
      const res = await fetch(`${API}/admin/orders/${orderId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Pin": pin
        },
        body: JSON.stringify({ status })
      });
      if (res.status === 401) {
        handleLogout();
        setAuthError("Session expired. Enter admin PIN again.");
        return;
      }
      if (!res.ok) throw new Error("Update failed");
      setOrders(current =>
        current.map(o => (o.order_id === orderId ? { ...o, status } : o))
      );
    } catch {
      alert(`Could not update order #${orderId}.`);
    }
  }

  async function updatePayment(orderId, paymentStatus) {
    try {
      const res = await fetch(`${API}/admin/orders/${orderId}/payment`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Pin": pin
        },
        body: JSON.stringify({ payment_status: paymentStatus })
      });
      if (res.status === 401) {
        handleLogout();
        setAuthError("Session expired. Enter admin PIN again.");
        return;
      }
      if (!res.ok) throw new Error("Payment update failed");
      const data = await res.json();
      setOrders(current =>
        current.map(o =>
          o.order_id === orderId
            ? {
                ...o,
                payment_status: data.payment_status,
                bill_requested: data.bill_requested
              }
            : o
        )
      );
    } catch {
      alert(`Could not update payment for order #${orderId}.`);
    }
  }

  async function clearCompleted() {
    try {
      const res = await fetch(`${API}/admin/${RESTAURANT}/orders/completed`, {
        method: "DELETE",
        headers: { "X-Admin-Pin": pin }
      });
      if (!res.ok) throw new Error("Delete failed");
      setOrders(current =>
        current.filter(o => ACTIVE_STATUSES.includes(o.status))
      );
      setConfirmClear(false);
    } catch {
      alert("Could not clear completed orders.");
    }
  }

  async function handleNewPhoto(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setNewImage(dataUrl);
    } catch {
      alert("Could not read that image.");
    }
  }

  async function handleItemPhoto(item, e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      const res = await fetch(`${API}/admin/menu/${item.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Pin": pin
        },
        body: JSON.stringify({ image_url: dataUrl })
      });
      if (!res.ok) throw new Error("Update failed");
      const updated = await res.json();
      setMenuItems(current =>
        current.map(m => (m.id === item.id ? updated : m))
      );
    } catch {
      alert(`Could not update photo for ${item.name}.`);
    }
  }

  async function addMenuItem(e) {
    e.preventDefault();
    const priceValue = Number(newPrice);
    if (!newName.trim() || !priceValue || priceValue <= 0) {
      alert("Enter a valid dish name and positive price.");
      return;
    }

    try {
      const res = await fetch(`${API}/admin/${RESTAURANT}/menu`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Pin": pin
        },
        body: JSON.stringify({
          name: newName.trim(),
          category: newCategory.trim() || "Food",
          description: newDescription.trim(),
          image_url: newImage,
          price: priceValue
        })
      });
      if (!res.ok) throw new Error("Add failed");
      const created = await res.json();
      setMenuItems(current => [...current, created]);
      setNewName("");
      setNewPrice("");
      setNewDescription("");
      setNewImage("");
    } catch {
      alert("Could not add menu item.");
    }
  }

  async function toggleAvailability(item) {
    try {
      const res = await fetch(`${API}/admin/menu/${item.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Pin": pin
        },
        body: JSON.stringify({ available: !item.available })
      });
      if (!res.ok) throw new Error("Update failed");
      const updated = await res.json();
      setMenuItems(current =>
        current.map(m => (m.id === item.id ? updated : m))
      );
    } catch {
      alert(`Could not update ${item.name}.`);
    }
  }

  async function editPrice(item) {
    const input = window.prompt(`New price for ${item.name} (₹):`, String(item.price));
    if (input === null) return;
    const priceValue = Number(input);
    if (!priceValue || priceValue <= 0) {
      alert("Enter a valid positive number.");
      return;
    }

    try {
      const res = await fetch(`${API}/admin/menu/${item.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Admin-Pin": pin
        },
        body: JSON.stringify({ price: priceValue })
      });
      if (!res.ok) throw new Error("Update failed");
      const updated = await res.json();
      setMenuItems(current =>
        current.map(m => (m.id === item.id ? updated : m))
      );
    } catch {
      alert(`Could not update price for ${item.name}.`);
    }
  }

  if (!pin) {
    return (
      <main style={styles.page}>
        <form onSubmit={handleLogin} style={styles.loginCard}>
          <h1>Admin Login</h1>
          <p>Enter the kitchen PIN to view and manage orders.</p>
          <input
            type="password"
            placeholder="Enter PIN"
            value={pinInput}
            onChange={e => setPinInput(e.target.value)}
            style={{ width: "100%", padding: 8, marginBottom: 12, boxSizing: "border-box" }}
          />
          <button type="submit" style={{ width: "100%" }}>
            Unlock Dashboard
          </button>
          {authError && <p role="alert" style={{ color: "crimson" }}>{authError}</p>}
        </form>
      </main>
    );
  }

  const activeCount = orders.filter(o =>
    ACTIVE_STATUSES.includes(o.status)
  ).length;
  const completedCount = orders.length - activeCount;

  const paidRevenue = orders
    .filter(o => o.payment_status === "paid" && o.status !== "cancelled")
    .reduce((sum, o) => sum + o.total, 0);

  const unpaidTotal = orders
    .filter(o => o.payment_status !== "paid" && o.status !== "cancelled")
    .reduce((sum, o) => sum + o.total, 0);

  const billRequests = orders.filter(o => o.bill_requested).length;

  const visibleOrders = orders.filter(o => {
    if (filter === "active") return ACTIVE_STATUSES.includes(o.status);
    if (filter === "completed") return !ACTIVE_STATUSES.includes(o.status);
    return true;
  });

  return (
    <main style={styles.page}>
      <div style={styles.header}>
        <h1>Urban Bites Admin</h1>
        <div style={styles.headerActions}>
          <button
            onClick={() => setSection("orders")}
            style={{ fontWeight: section === "orders" ? "bold" : "normal" }}
          >
            Orders ({activeCount})
          </button>
          <button
            onClick={() => setSection("menu")}
            style={{ fontWeight: section === "menu" ? "bold" : "normal" }}
          >
            Menu ({menuItems.length})
          </button>
          <button onClick={() => setSoundOn(s => !s)}>
            {soundOn ? "🔔 Sound: ON" : "🔕 Sound: OFF"}
          </button>
          <a href="/qr">Table QR Codes →</a>
          <button onClick={handleLogout}>Lock</button>
        </div>
      </div>

      {section === "orders" ? (
        <>
          <div style={styles.summaryBar}>
            <span>Paid Revenue: <strong>₹{paidRevenue.toFixed(2)}</strong></span>
            <span>Unpaid: <strong>₹{unpaidTotal.toFixed(2)}</strong></span>
            <span>
              Bill Requests:{" "}
              <strong style={{ color: billRequests > 0 ? "#dc2626" : "inherit" }}>
                {billRequests}
              </strong>
            </span>
          </div>

          <div style={styles.tabs}>
            <button
              onClick={() => setFilter("active")}
              style={{ fontWeight: filter === "active" ? "bold" : "normal" }}
            >
              Active ({activeCount})
            </button>
            <button
              onClick={() => setFilter("completed")}
              style={{ fontWeight: filter === "completed" ? "bold" : "normal" }}
            >
              Completed ({completedCount})
            </button>
            <button
              onClick={() => setFilter("all")}
              style={{ fontWeight: filter === "all" ? "bold" : "normal" }}
            >
              All ({orders.length})
            </button>

            {completedCount > 0 && !confirmClear && (
              <button onClick={() => setConfirmClear(true)} style={{ color: "#dc2626" }}>
                🗑 Clear Completed ({completedCount})
              </button>
            )}

            {completedCount > 0 && confirmClear && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <strong>Are you sure you want to clear?</strong>
                <button onClick={clearCompleted} style={{ color: "#dc2626", fontWeight: "bold" }}>
                  Yes
                </button>
                <button onClick={() => setConfirmClear(false)}>No</button>
              </span>
            )}
          </div>

          {loading && <p>Loading orders...</p>}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && visibleOrders.length === 0 && (
            <p>No {filter === "all" ? "" : filter} orders.</p>
          )}

          <div style={styles.grid}>
            {visibleOrders.map(order => (
              <article
                key={order.order_id}
                style={
                  order.status === "pending" ? styles.pendingCard : styles.card
                }
              >
                <div style={styles.row}>
                  <strong>Order #{order.order_id}</strong>
                  <span>Table {order.table}</span>
                </div>

                <p>
                  Status: <strong>{order.status}</strong> •{" "}
                  <strong
                    style={{
                      color: order.payment_status === "paid" ? "#15803d" : "#b45309"
                    }}
                  >
                    {order.payment_status === "paid" ? "Paid ✓" : "Unpaid"}
                  </strong>
                </p>

                {order.bill_requested && (
                  <p style={{ color: "#dc2626", fontWeight: "bold" }}>
                    🧾 Bill Requested!
                  </p>
                )}

                {order.items.map((item, index) => (
                  <div key={index} style={styles.row}>
                    <span>
                      {item.name} × {item.quantity}
                    </span>
                    <span>₹{item.price * item.quantity}</span>
                  </div>
                ))}

                {order.customer_note && <p>Note: {order.customer_note}</p>}

                <div style={{ ...styles.row, marginTop: 12 }}>
                  <strong>Total</strong>
                  <strong>₹{order.total}</strong>
                </div>

                {NEXT[order.status] && (
                  <div style={{ ...styles.row, marginTop: 12 }}>
                    <button
                      onClick={() =>
                        updateStatus(order.order_id, NEXT[order.status].status)
                      }
                    >
                      {NEXT[order.status].label}
                    </button>
                    <button
                      onClick={() => {
                        if (window.confirm(`Cancel order #${order.order_id}?`)) {
                          updateStatus(order.order_id, "cancelled");
                        }
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {order.status !== "cancelled" && (
                  <div style={{ marginTop: 8 }}>
                    <button
                      onClick={() =>
                        updatePayment(
                          order.order_id,
                          order.payment_status === "paid" ? "unpaid" : "paid"
                        )
                      }
                      style={{ width: "100%" }}
                    >
                      {order.payment_status === "paid"
                        ? "Mark Unpaid"
                        : "Mark Paid ✓"}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </>
      ) : (
        <>
          <form onSubmit={addMenuItem} style={styles.formCard}>
            <h2 style={{ margin: 0 }}>Add New Dish</h2>
            <input
              placeholder="Dish name (e.g. Masala Chai)"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              required
            />
            <input
              placeholder="Category (e.g. Drinks)"
              value={newCategory}
              onChange={e => setNewCategory(e.target.value)}
            />
            <input
              type="number"
              min="1"
              step="0.01"
              placeholder="Price in ₹"
              value={newPrice}
              onChange={e => setNewPrice(e.target.value)}
              required
            />
            <input
              placeholder="Short description (optional)"
              value={newDescription}
              onChange={e => setNewDescription(e.target.value)}
            />
            <label>
              Dish Photo (from gallery):{" "}
              <input type="file" accept="image/*" onChange={handleNewPhoto} />
            </label>
            {newImage && (
              <img src={newImage} alt="Preview" style={styles.thumb} />
            )}
            <button type="submit">Add to Menu</button>
          </form>

          <div style={styles.grid}>
            {menuItems.map(item => (
              <article
                key={item.id}
                style={{
                  ...styles.card,
                  opacity: item.available ? 1 : 0.6
                }}
              >
                {item.image_url && (
                  <img src={item.image_url} alt={item.name} style={styles.thumb} />
                )}
                <div style={styles.row}>
                  <strong>{item.name}</strong>
                  <strong>₹{item.price}</strong>
                </div>
                <p>{item.category}</p>
                <p>
                  Status:{" "}
                  <strong>{item.available ? "Available" : "Out of Stock"}</strong>
                </p>
                <div style={{ ...styles.row, flexWrap: "wrap" }}>
                  <button onClick={() => toggleAvailability(item)}>
                    {item.available ? "Mark Out of Stock" : "Mark Available"}
                  </button>
                  <button onClick={() => editPrice(item)}>Edit Price</button>
                  <label style={{ cursor: "pointer", padding: "6px 10px", border: "1px solid #999", borderRadius: 6 }}>
                    📷 Photo
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={e => handleItemPhoto(item, e)}
                    />
                  </label>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

export default Admin;