import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";

const styles = {
  page: { maxWidth: 960, margin: "0 auto", padding: 24, textAlign: "left" },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
    marginBottom: 24
  },
  controls: { display: "flex", alignItems: "center", gap: 12 },
  input: { width: 70, padding: "6px 8px" },
  grid: {
    display: "grid",
    gap: 16,
    gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))"
  },
  card: {
    border: "1px solid #999",
    borderRadius: 10,
    padding: 16,
    textAlign: "center"
  },
  url: { fontSize: 12, wordBreak: "break-all", marginTop: 8 }
};

function QR() {
  const [tableCount, setTableCount] = useState(6);
  const origin = window.location.origin;
  const tables = Array.from({ length: tableCount }, (_, i) => i + 1);

  return (
    <main style={styles.page}>
      <div style={styles.header}>
        <h1>Urban Bites — Table QR Codes</h1>
        <div style={styles.controls}>
          <label>
            Tables:{" "}
            <input
              type="number"
              min="1"
              max="50"
              value={tableCount}
              onChange={e =>
                setTableCount(Math.max(1, Number(e.target.value) || 1))
              }
              style={styles.input}
            />
          </label>
          <button onClick={() => window.print()}>Print QR Codes</button>
        </div>
      </div>

      <div style={styles.grid}>
        {tables.map(table => {
          const url = `${origin}/?table=${table}`;
          return (
            <article key={table} style={styles.card}>
              <h2>Table {table}</h2>
              <div style={{ background: "#fff", padding: 12, display: "inline-block" }}>
                <QRCodeSVG value={url} size={160} />
              </div>
              <p style={styles.url}>
                <a href={url}>{url}</a>
              </p>
            </article>
          );
        })}
      </div>
    </main>
  );
}

export default QR;