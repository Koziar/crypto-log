import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ErrorBoundary caught:", error, info.componentStack);
  }

  render() {
    if (this.state.hasError && this.state.error) {
      return (
        <div
          style={{
            padding: "24px",
            maxWidth: "600px",
            margin: "0 auto",
            fontFamily: "system-ui, sans-serif",
            background: "#fef2f2",
            color: "#991b1b",
            border: "1px solid #fecaca",
            borderRadius: "8px",
            marginTop: "24px",
          }}
        >
          <h2 style={{ margin: "0 0 12px", fontSize: "18px" }}>
            Something went wrong
          </h2>
          <pre
            style={{
              margin: 0,
              fontSize: "13px",
              overflow: "auto",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
          >
            {this.state.error.message}
          </pre>
          {this.state.error.stack && (
            <details style={{ marginTop: "12px" }}>
              <summary style={{ cursor: "pointer", fontSize: "13px" }}>
                Stack trace
              </summary>
              <pre
                style={{
                  marginTop: "8px",
                  fontSize: "11px",
                  overflow: "auto",
                  whiteSpace: "pre-wrap",
                  opacity: 0.9,
                }}
              >
                {this.state.error.stack}
              </pre>
            </details>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}
