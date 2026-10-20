module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  watchman: false,
  moduleFileExtensions: ["ts", "js"],
  testMatch: ["**/*.test.ts"],
  transform: {
    "^.+\\.tsx?$": "ts-jest"
  },
  collectCoverageFrom: ["src/**/*.ts", "!src/**/*.test.ts", "!src/index.ts"],
  coverageThreshold: {
    global: {
      statements: 85,
      branches: 85,
      functions: 90,
      lines: 85
    }
  }
};
