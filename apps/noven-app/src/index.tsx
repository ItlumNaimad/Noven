/* @refresh reload */
import { render } from 'solid-js/web';

import './styles/global.css';
import './styles/forms.css';
import './styles/modal.css';
import './styles/bento-cockpit.css';
import App from './App';

const root = document.getElementById('root');

if (root) {
  render(() => <App />, root);
}
