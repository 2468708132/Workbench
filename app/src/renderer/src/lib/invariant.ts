/** 断言：条件不成立时抛出带可读信息的错误（用于权限收口等内部不变量）。 */
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
