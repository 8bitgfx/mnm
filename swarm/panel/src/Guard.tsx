// When something can't be drawn, only that part says so. The rest of the panel, and T3 Code around it, go on.
import { Component, type ReactNode } from "react";

export class Guard extends Component<{ children: ReactNode; onClose?: () => void; again?: number }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  /** With other things to draw it may well work. */
  override componentDidUpdate(before: { again?: number }) {
    if (this.state.failed && before.again !== this.props.again) this.setState({ failed: false });
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    const { onClose } = this.props;
    return (
      <section className={onClose ? "m-card m-broken" : "m-card"} role="alert">
        <p style={{ fontWeight: 600 }}>This can't be shown</p>
        <p className="m-sub">Your jobs go on. Only this part of the panel has a problem.</p>
        <button type="button" className="m-done" style={{ marginTop: 10 }} onClick={onClose ?? (() => this.setState({ failed: false }))}>
          {onClose ? "Close" : "Try again"}
        </button>
      </section>
    );
  }
}
