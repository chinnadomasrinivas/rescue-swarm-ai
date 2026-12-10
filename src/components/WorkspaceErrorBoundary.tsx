import { Component } from 'react';
import type { ReactNode } from 'react';
import { Panel } from './Panel';

export class WorkspaceErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Panel title="This workspace could not load">
        <p className="mb-4 text-sm text-slate-600" role="alert">You can use the navigation to open another workspace or reload this page.</p>
        <button type="button" className="primary-button" onClick={() => window.location.reload()}>Reload page</button>
      </Panel>
    );
  }
}
