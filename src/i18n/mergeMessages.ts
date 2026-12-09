type MessageMap = Record<string, unknown>;

function isMessageMap(value: unknown): value is MessageMap {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneMessageValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(cloneMessageValue);
  }
  if (isMessageMap(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, cloneMessageValue(child)])
    );
  }
  return value;
}

function mergeMessageValue(baseValue: unknown, overrideValue: unknown): unknown {
  if (isMessageMap(baseValue) && isMessageMap(overrideValue)) {
    return mergeMessageMaps(baseValue, overrideValue);
  }
  if (Array.isArray(baseValue)) {
    return cloneMessageValue(Array.isArray(overrideValue) ? overrideValue : baseValue);
  }
  if (typeof baseValue === "string") {
    return typeof overrideValue === "string" && overrideValue.length > 0
      ? overrideValue
      : baseValue;
  }
  if (isMessageMap(baseValue)) {
    return cloneMessageValue(baseValue);
  }
  return overrideValue === undefined ? cloneMessageValue(baseValue) : cloneMessageValue(overrideValue);
}

function mergeMessageMaps(base: MessageMap, override: MessageMap): MessageMap {
  const merged: MessageMap = {};

  for (const [key, baseValue] of Object.entries(base)) {
    merged[key] = mergeMessageValue(baseValue, override[key]);
  }
  for (const [key, overrideValue] of Object.entries(override)) {
    if (!(key in base)) {
      merged[key] = cloneMessageValue(overrideValue);
    }
  }

  return merged;
}

export function deepMergeMessages(base: MessageMap, override: MessageMap): MessageMap {
  return mergeMessageMaps(base, override);
}
