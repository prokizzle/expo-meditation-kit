const path = require('path');

const packages = [
  'expo-meditation-audio',
  'expo-meditation-player',
  'meditation-catalog',
  'meditation-health',
  'meditation-playback',
];


/** @type {import('jest').Config} */
module.exports = {
  passWithNoTests: true,
  projects: packages.map((name) => ({
    displayName: name,
    rootDir: path.join(__dirname, 'packages', name),
    testEnvironment: 'jsdom',
    transform: {
      '^.+\\.(js|jsx|ts|tsx)$': [
        'babel-jest',
        { rootMode: 'upward', plugins: ['@babel/plugin-transform-dynamic-import'] },
      ],
    },
    transformIgnorePatterns: [],
    moduleNameMapper: {
      '^@prokizzle/(.*)$': '<rootDir>/../$1/src',
    },
    testMatch: ['<rootDir>/src/**/*.test.ts', '<rootDir>/plugin/**/*.test.ts'],
  })),
};
