import { Component } from 'react';

/** Évite un écran vide en cas d'erreur d'affichage inattendue. */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error(error, info);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="main narrow">
        <div className="alert error" role="alert">
          Une erreur d'affichage est survenue. Recharge la page ; si le problème persiste, contacte l'organisation.
        </div>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>
          Recharger
        </button>
      </main>
    );
  }
}
