import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import "./App.css";

const API = import.meta.env.VITE_API_URL || `http://${window.location.hostname}:8000`;
const RESTAURANT = "demo-cafe";
const UPI_ID = import.meta.env.VITE_UPI_ID || "urbanbites@upi";
const params = new URLSearchParams(window.location.search);
const parsedTable = Number.parseInt(params.get("table") || "", 10);
const TABLE = Number.isInteger(parsedTable) && parsedTable > 0 ? parsedTable : 1;

const ORDER_STEPS = ["pending", "accepted", "preparing", "ready", "completed"];
const ORDER_STORAGE_KEY = `urban_bites_order_${RESTAURANT}_${TABLE}`;

function App() {
  const [menu, setMenu] = useState([]);
  const [cart, setCart] = useState([]);
  const [category, setCategory] = useState("All");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [placing, setPlacing] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [paying, setPaying] = useState(false);
  const [activeOrder, setActiveOrder] = useState(() => {
  try {
    const saved = localStorage.getItem(ORDER_STORAGE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
});

useEffect(() => {
  try {
    if (activeOrder) {
      localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(activeOrder));
    } else {
      localStorage.removeItem(ORDER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}, [activeOrder]);
  useEffect(() => {
    fetch(`${API}/r/${RESTAURANT}/menu?table=${TABLE}`)
      .then(res => {
        if (!res.ok) throw new Error("Could not load menu");
        return res.json();
      })
      .then(data => setMenu(data.menu || []))
      .catch(() => setMessage("Cannot connect to restaurant server."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!activeOrder) return;
    if (
      activeOrder.status === "cancelled" ||
      (activeOrder.status === "completed" && activeOrder.payment_status === "paid")
    ) {
      return;
    }

    const timer = setInterval(async () => {
      try {
        const res = await fetch(
          `${API}/r/${RESTAURANT}/orders/${activeOrder.order_id}`
        );
        if (res.status === 404) {
  setActiveOrder(null);
  return;
}
if (!res.ok) return;
        const updated = await res.json();
        setActiveOrder(updated);
      } catch {
        // Keep polling on transient network errors
      }
    }, 4000);

    return () => clearInterval(timer);
  }, [activeOrder?.order_id, activeOrder?.status, activeOrder?.payment_status]);

  const categories = [
    "All",
    ...new Set(menu.map(item => item.category))
  ];

  const filteredMenu = category === "All"
    ? menu
    : menu.filter(item => item.category === category);

  const addItem = item => {
    setMessage("");
    setCart(current => {
      const existing = current.find(x => x.id === item.id);

      if (existing) {
        return current.map(x =>
          x.id === item.id
            ? { ...x, quantity: x.quantity + 1 }
            : x
        );
      }

      return [...current, { ...item, quantity: 1 }];
    });
  };

  const changeQuantity = (id, amount) => {
    setCart(current =>
      current
        .map(item =>
          item.id === id
            ? { ...item, quantity: item.quantity + amount }
            : item
        )
        .filter(item => item.quantity > 0)
    );
  };

  const total = cart.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  async function placeOrder() {
    if (!cart.length) return;

    setPlacing(true);
    setMessage("");

    try {
      const response = await fetch(
        `${API}/r/${RESTAURANT}/orders`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            table_number: TABLE,
            customer_note: note,
            items: cart.map(item => ({
              menu_item_id: item.id,
              quantity: item.quantity
            }))
          })
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Order failed");
      }

      setMessage(
        `Order #${data.order_id} placed successfully! Total: ₹${data.total}`
      );
      setActiveOrder(data);
      setCart([]);
      setNote("");

    } catch (error) {
      setMessage(error.message);
    } finally {
      setPlacing(false);
    }
  }
    async function requestBill() {
    if (!activeOrder) return;
    try {
      const res = await fetch(
        `${API}/r/${RESTAURANT}/orders/${activeOrder.order_id}/request-bill`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error("Failed");
      setActiveOrder(prev => (prev ? { ...prev, bill_requested: true } : prev));
    } catch {
      alert("Could not request bill. Please try again.");
    }
  }
  async function handleDemoPay() {
    if (!activeOrder) return;
    setPaying(true);
    try {
      const res = await fetch(
        `${API}/r/${RESTAURANT}/orders/${activeOrder.order_id}/demo-pay`,
        { method: "POST" }
      );
      if (!res.ok) throw new Error("Payment failed");
      setActiveOrder(prev =>
        prev ? { ...prev, payment_status: "paid", bill_requested: false } : prev
      );
      setShowPayModal(false);
    } catch {
      alert("Payment failed. Please try again.");
    } finally {
      setPaying(false);
    }
  }

  const currentStepIndex = activeOrder
    ? ORDER_STEPS.indexOf(activeOrder.status)
    : -1;

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <span className="brand-icon">🍽️</span>
          <div>
            <h2>Urban Bites</h2>
            <p>Fresh food, happy moments</p>
          </div>
        </div>
        <div className="table-tag">TABLE {TABLE}</div>
      </header>

      <section className="hero">
        <div>
          <span className="eyebrow">WELCOME TO URBAN BITES</span>
          <h1>Good food.<br />Great mood.</h1>
          <p>Explore our menu and order your favourites.</p>
          <a href="#menu" className="hero-button">
            Explore Menu ↓
          </a>
        </div>
        <div className="hero-food">🍔</div>
      </section>

      <main id="menu" className="main">
        <div className="section-heading">
          <div>
            <span className="eyebrow">OUR MENU</span>
            <h2>Discover our dishes</h2>
          </div>
          <span className="menu-count">{menu.length} items</span>
        </div>

        <div className="categories">
          {categories.map(cat => (
            <button
              key={cat}
              className={category === cat ? "active" : ""}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="status">Loading delicious food...</p>
        ) : (
          <div className="menu-grid">
            {filteredMenu.map(item => {
              const quantity =
                cart.find(x => x.id === item.id)?.quantity || 0;

              return (
                             <article
               className="food-card"
               key={item.id}
               style={item.available === false ? { opacity: 0.7 } : undefined}
             >
              <div
                 className="food-image"
                 style={item.image_url ? { overflow: "hidden", padding: 0 } : undefined}
               >
                 {item.image_url ? (
                   <img
                     src={item.image_url}
                     alt={item.name}
                     style={{ width: "100%", height: "100%", objectFit: "cover" }}
                   />
                 ) : item.category?.toLowerCase().includes("pizza") ? (
                   "🍕"
                 ) : item.category?.toLowerCase().includes("drink") ? (
                   "🥤"
                 ) : item.category?.toLowerCase().includes("side") ? (
                   "🍟"
                 ) : (
                   "🍔"
                 )}
               </div>

               <div className="food-info">
                 <span className="food-category">
                   {item.category}
                 </span>
                 <h3>{item.name}</h3>
                 <p>{item.description || "Freshly prepared for you."}</p>

                 <div className="food-bottom">
                   <strong>₹{item.price}</strong>

                   {item.available === false ? (
                     <span style={{ color: "#dc2626", fontWeight: "bold" }}>
                       Out of Stock
                     </span>
                   ) : quantity === 0 ? (
                     <button
                       className="add-button"
                       onClick={() => addItem(item)}
                     >
                       + Add
                     </button>
                   ) : (
                     <div className="quantity">
                       <button onClick={() => changeQuantity(item.id, -1)}>
                         −
                       </button>
                       <span>{quantity}</span>
                       <button onClick={() => changeQuantity(item.id, 1)}>
                         +
                       </button>
                     </div>
                   )}
                 </div>
               </div>
             </article>
              );
            })}
          </div>
        )}

        {!loading && menu.length === 0 && (
          <p className="status">No menu items available.</p>
        )}

        {cart.length > 0 && (
          <section className="cart">
            <h2>Your order 🛒</h2>

            {cart.map(item => (
              <div className="cart-item" key={item.id}>
                <span>{item.name} × {item.quantity}</span>
                <strong>₹{item.price * item.quantity}</strong>
              </div>
            ))}

            <textarea
              placeholder="Special instructions (e.g. less spicy)"
              value={note}
              onChange={e => setNote(e.target.value)}
            />

            <div className="total">
              <span>Total amount</span>
              <strong>₹{total}</strong>
            </div>

            <button
              className="checkout"
              onClick={placeOrder}
              disabled={placing}
            >
              {placing ? "Placing order..." : "Place Order →"}
            </button>
          </section>
        )}

        {message && (
          <div className="message">{message}</div>
        )}

        {activeOrder && (
          <section className="cart" style={{ marginTop: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2>Live Order Tracker</h2>
              <button onClick={() => setActiveOrder(null)}>Dismiss</button>
            </div>

            <p>
              <strong>Order #{activeOrder.order_id}</strong> • Table {activeOrder.table} • Total ₹{activeOrder.total}
            </p>

            {activeOrder.status === "cancelled" ? (
              <p><strong>Status: Cancelled</strong></p>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                {ORDER_STEPS.map((step, index) => {
                  const reached = index <= currentStepIndex;
                  return (
                    <span
                      key={step}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 999,
                        border: "1px solid #999",
                        fontWeight: step === activeOrder.status ? "bold" : "normal",
                        opacity: reached ? 1 : 0.45
                      }}
                    >
                      {reached ? "✓ " : ""}{step}
                    </span>
                  );
                })}
              </div>
            )}
                        <div style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <span>
                Payment:{" "}
                <strong style={{ color: activeOrder.payment_status === "paid" ? "#15803d" : "#b45309" }}>
                  {activeOrder.payment_status === "paid" ? "Paid ✓" : "Unpaid"}
                </strong>
              </span>

                            {activeOrder.status !== "cancelled" &&
                activeOrder.payment_status !== "paid" && (
                  <>
                    <button onClick={() => setShowPayModal(true)}>
                      💳 Pay Online (UPI)
                    </button>
                    {activeOrder.bill_requested ? (
                      <span>🧾 Bill requested — staff will be right with you.</span>
                    ) : (
                      <button onClick={requestBill}>🧾 Request Bill</button>
                    )}
                  </>
                )}
            </div>
          </section>
        )}
      </main>
            {showPayModal && activeOrder && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 1000
          }}
        >
          <div
            style={{
              background: "#fff",
              color: "#111",
              borderRadius: 12,
              padding: 24,
              maxWidth: 340,
              width: "100%",
              textAlign: "center"
            }}
          >
            <h2 style={{ marginTop: 0 }}>Pay ₹{activeOrder.total}</h2>
            <p style={{ marginBottom: 12 }}>
              Order #{activeOrder.order_id} • Table {activeOrder.table}
            </p>
            <div style={{ background: "#fff", padding: 10, display: "inline-block" }}>
              <QRCodeSVG
                value={`upi://pay?pa=${UPI_ID}&pn=Urban%20Bites&am=${activeOrder.total}&cu=INR`}
                size={170}
              />
            </div>
            <p style={{ fontSize: 13, margin: "10px 0" }}>
              Scan with any UPI app or{" "}
              <a
                href={`upi://pay?pa=${UPI_ID}&pn=Urban%20Bites&am=${activeOrder.total}&cu=INR`}
              >
                Open UPI App
              </a>
            </p>
            <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
              <button onClick={handleDemoPay} disabled={paying}>
                {paying ? "Confirming..." : "✓ Confirm Payment (Demo)"}
              </button>
              <button onClick={() => setShowPayModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      <footer>
        <h3>Urban Bites 🍽️</h3>
        <p>Thank you for dining with us!</p>
        <small>Powered by QR Restaurant OS</small>
      </footer>
    </div>
  );
}

export default App;