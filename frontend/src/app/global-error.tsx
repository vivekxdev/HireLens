"use client";

import * as React from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#fafafc",
          color: "#0f172a",
          fontFamily:
            'Inter, "Segoe UI", ui-sans-serif, system-ui, -apple-system, sans-serif',
          padding: "16px",
        }}
      >
        <main
          style={{
            maxWidth: "420px",
            width: "100%",
            textAlign: "center",
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "14px",
            padding: "32px 24px",
            boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
          }}
        >
          <h1 style={{ fontSize: "20px", fontWeight: 600, margin: "0 0 8px" }}>
            HireLens ran into an unexpected error
          </h1>
          <p
            style={{
              fontSize: "14px",
              lineHeight: 1.5,
              color: "#516075",
              margin: "0 0 20px",
            }}
          >
            Please retry loading the application. If the issue persists, reload
            your browser tab.
          </p>
          {error.digest ? (
            <p
              style={{
                fontSize: "12px",
                fontFamily: "monospace",
                color: "#5f6b7d",
                margin: "0 0 20px",
              }}
            >
              Reference: {error.digest}
            </p>
          ) : null}
          <div style={{ display: "flex", justifyContent: "center", gap: "12px" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                backgroundColor: "#4f46e5",
                color: "#ffffff",
                border: "none",
                borderRadius: "10px",
                padding: "9px 16px",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <a
              href="/dashboard"
              style={{
                backgroundColor: "#ffffff",
                color: "#0f172a",
                border: "1px solid #cbd5e1",
                borderRadius: "10px",
                padding: "9px 16px",
                fontSize: "14px",
                fontWeight: 500,
                textDecoration: "none",
              }}
            >
              Dashboard
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
