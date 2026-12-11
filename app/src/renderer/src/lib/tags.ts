/** 把「用逗号分隔的标签输入」切成去重前的字符串数组（中英文逗号都认）。 */
export function splitTagInput(value: string): string[] {
  return value
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '')
}
