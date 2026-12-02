import { execute } from "./dev-compute";

self.onmessage = async ({ data }) => {
  try {
    const { operation, value, auxiliary, option, target } = data;
    self.postMessage({
      result: await execute(operation, value, auxiliary, option, target),
    });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
