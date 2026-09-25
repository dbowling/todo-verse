import { MemoryStore } from './memory';
import { runStoreContractTests } from './storeContract';

runStoreContractTests('MemoryStore', () => new MemoryStore());
