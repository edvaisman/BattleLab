import { decisions } from './decisions.mjs';
import { navigation } from './navigation.mjs';
try {
  postMessage({ decisions: decisions(), navigation: await navigation() });
} catch (e) {
  postMessage({ error: String(e) });
}
