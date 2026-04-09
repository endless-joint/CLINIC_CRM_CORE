import { Component, ErrorInfo, ReactNode } from 'react'

interface Props { children: ReactNode }
interface State { hasError: boolean; error: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary] Uncaught error:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 32, fontFamily: 'sans-serif', direction: 'rtl' }}>
          <h2 style={{ color: '#c0392b' }}>حدث خطأ غير متوقع</h2>
          <p style={{ color: '#555' }}>يرجى إعادة تشغيل التطبيق. إذا استمرت المشكلة، تواصل مع الدعم الفني.</p>
          <pre style={{ fontSize: 11, color: '#999', whiteSpace: 'pre-wrap' }}>
            {this.state.error?.message}
          </pre>
          <button onClick={() => this.setState({ hasError: false, error: null })}
            style={{ marginTop: 16, padding: '8px 24px', cursor: 'pointer' }}>
            إعادة المحاولة
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

