// Runs after each test file's tests: let any mocked async work (data loads that
// resolve after the assertion) settle before jest tears the environment down,
// otherwise late promises throw "import after the environment was torn down".
afterEach(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});
