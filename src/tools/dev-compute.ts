import { XMLParser, XMLBuilder, XMLValidator } from "fast-xml-parser";
import { parse as yamlParse, stringify as yamlStringify } from "yaml";
import { parse as tomlParse, stringify as tomlStringify } from "smol-toml";
import { diffLines } from "diff";

export async function execute(
  operation: string,
  value: string,
  auxiliary: string,
  option: string,
  target: string,
) {
  if (operation === "regex") {
    const source = new RegExp(auxiliary, option);
    const matches = source.global
      ? [...value.matchAll(source)]
      : [source.exec(value)].filter((match) => match !== null);
    return JSON.stringify(
      matches.map((match) => ({
        index: match.index,
        match: match[0],
        ...(match.length > 1 ? { groups: match.slice(1) } : {}),
      })),
      null,
      2,
    );
  }
  if (operation === "diff")
    return (
      diffLines(auxiliary, value, { timeout: 3500 }) ??
      (() => {
        throw new Error("The diff exceeded the computation limit.");
      })()
    );
  if (operation === "structured") {
    const options = {
      ignoreAttributes: false,
      processEntities: false,
      format: true,
      suppressEmptyNode: true,
    };
    const parseXML = () => {
      if (/<!DOCTYPE|<!ENTITY/i.test(value))
        throw new Error(
          "XML document types and entity declarations are unsupported.",
        );
      const valid = XMLValidator.validate(value);
      if (valid !== true) throw new Error(valid.err.msg);
      return new XMLParser(options).parse(value);
    };
    const input =
      option === "json"
        ? JSON.parse(value)
        : option === "yaml"
          ? yamlParse(value)
          : option === "toml"
            ? tomlParse(value)
            : parseXML();
    if (target === "json") return JSON.stringify(input, null, 2);
    if (target === "yaml") return yamlStringify(input);
    if (target === "toml") return tomlStringify(input);
    if (typeof input !== "object" || input === null)
      throw new Error("XML output requires an object.");
    const root =
      option === "xml"
        ? input
        : { root: Array.isArray(input) ? { item: input } : input };
    const result = new XMLBuilder(options).build(root);
    const validation = XMLValidator.validate(result);
    if (validation !== true) throw new Error(validation.err.msg);
    return result;
  }
  if (operation === "format") {
    const prettier = await import("prettier/standalone");
    if (option === "css")
      return prettier.format(value, {
        parser: "css",
        plugins: [await import("prettier/plugins/postcss")],
      });
    if (option === "html")
      return prettier.format(value, {
        parser: "html",
        plugins: [await import("prettier/plugins/html")],
      });
    return prettier.format(value, {
      parser: option === "typescript" ? "babel-ts" : "babel",
      plugins: [
        await import("prettier/plugins/babel"),
        await import("prettier/plugins/estree"),
      ],
    });
  }
  throw new Error("Unknown processing operation.");
}
