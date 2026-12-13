import { Component, type ReactNode } from 'react';

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="main-content">
        <h1>AUreka</h1>
        <p role="alert">The workspace stopped rendering. Reload to check the current call before sending another request.</p>
        <button onClick={() => location.reload()}>Reload workspace</button>
      </main>
    );
  }
}
