import React from 'react';

export default class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null, errorInfo: null };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }

    componentDidCatch(error, errorInfo) {
        console.error("ErrorBoundary caught an error:", error, errorInfo);
        this.setState({ errorInfo });
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-6 text-center">
                    <h1 className="text-xl font-bold text-white">Something went wrong</h1>
                    <p className="text-sm text-slate-400 mt-2 max-w-sm">Reload the page. Your saved building stays on your account.</p>
                    <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="mt-6 bg-white text-slate-900 font-bold px-4 py-2 rounded-xl"
                    >
                        Reload
                    </button>
                </div>
            );
        }

        return this.props.children;
    }
}
