import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Register for every suite even when workers reuse the React module.
afterEach(cleanup);
