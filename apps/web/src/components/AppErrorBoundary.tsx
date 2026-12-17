import { Component, type ReactNode } from 'react';

/**
 * S14 fail-safe error boundaries.
 *
 * Contract (both boundaries):
 * - A render crash in children never blanks the whole page: the fallback is
 *   static, generic copy with a recovery action.
 * - The fallback NEVER renders the caught error, its stack, or any child
 *   data. Error messages in this app can quote untrusted model/transcript
 *   text, so echoing them could surface a verification code or other secret
 *   in the error UI. Nothing from the failed subtree reaches the fallback.
 * - componentDidCatch logs only a fixed string (no message, no stack).
 */

interface BoundaryProps {
  children: ReactNode;
  /** Static, developer-supplied section name (never user/model data). */
  label?: string;
}

const FALLBACK_TEXT =
  'This part of the workspace stopped rendering. Nothing was sent again automatically. ' +
  'Check the current call state, then retry this section or reload.';

export class AppErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(): void {
    // Deliberately no error/message/stack logging: see contract above.
    console.error('[aureka] render error contained by AppErrorBoundary');
  }

  private reset = () => {
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="main-content">
        <h1>AUreka</h1>
        <p role="alert">{FALLBACK_TEXT}</p>
        <button onClick={this.reset}>Retry workspace</button>{' '}
        <button onClick={() => location.reload()}>Reload workspace</button>
      </main>
    );
  }
}

/**
 * Granular boundary for one workspace section (e.g. the tabbed main area):
 * a crash there leaves the header/call controls usable instead of replacing
 * the whole app.
 */
export class SectionErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(): void {
    console.error('[aureka] render error contained by SectionErrorBoundary');
  }

  private reset = () => {
    this.setState({ failed: false });
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card-box" role="alert" aria-label={this.props.label ?? 'Workspace section error'}>
        <strong>{this.props.label ?? 'Workspace section'} unavailable</strong>
        <p>{FALLBACK_TEXT}</p>
        <button onClick={this.reset}>Retry this section</button>{' '}
        <button onClick={() => location.reload()}>Reload workspace</button>
      </div>
    );
  }
}
