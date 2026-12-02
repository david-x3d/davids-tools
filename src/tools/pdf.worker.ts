import wasmUrl from "@arshad-shah/qpdf-wasm/qpdf.wasm?url";
import { configure, decrypt, encrypt, optimize } from "@arshad-shah/qpdf-wasm";

configure({ wasmUrl });
self.onmessage = async ({ data }) => {
  try {
    const { operation, password, bytes } = data;
    const input = new Uint8Array(bytes);
    const result =
      operation === "encrypt"
        ? await encrypt(input, {
            userPassword: password,
            ownerPassword: crypto.randomUUID(),
          })
        : operation === "decrypt"
          ? await decrypt(input, password)
          : await optimize(input);
    self.postMessage(
      { bytes: result.bytes.buffer, warnings: result.warnings },
      { transfer: [result.bytes.buffer] },
    );
  } catch (reason) {
    self.postMessage({
      error: reason instanceof Error ? reason.message : String(reason),
    });
  }
};
