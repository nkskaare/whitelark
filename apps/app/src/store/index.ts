// The app's one item store: localStorage, told of other tabs' writes.
import { LocalItems } from './localItems';

export const items = new LocalItems(localStorage);
addEventListener('storage', (e) => items.writtenElsewhere(e.key));
