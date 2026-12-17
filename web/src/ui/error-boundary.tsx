import { Component, type ReactNode } from "react";
import { ErrorBox } from "./states";

interface Props {
  /** The page's h1 when this fallback replaces it (visually hidden: the layout stays as it is). Omit it when the page keeps its own h1. */
  heading?: string;
  title: string;
  hint: string;
  code: string;
  /** When this changes after a failure the boundary tries its children again (a new frame, a new snapshot). */
  resetKey?: unknown;
  /** Show "Try again". */
  retry?: boolean;
  children: ReactNode;
}

/**
 * Untrusted or malformed data can make a render throw. Without a boundary React unmounts the whole tree, proof line,
 * header and footer included; with one, only this subtree is replaced by the designed ErrorBox and the page keeps its frame.
 */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const { heading, title, hint, code, retry } = this.props;
    return (
      <div className="page-narrow">
        {heading ? <h1 className="sr-only">{heading}</h1> : null}
        <ErrorBox title={title} hint={hint} code={code} onRetry={retry ? () => this.setState({ failed: false }) : undefined} />
      </div>
    );
  }
}
