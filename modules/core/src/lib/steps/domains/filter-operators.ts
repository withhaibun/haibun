/**
 * The operators of a store's filter. The comparisons of `whose`, a variable's comparisons and a class expression's facets each map to
 * one of them. The module imports nothing, so a module that the quad types reach through an import cycle reads them as it loads.
 */
export const FILTER_OPERATORS = ["eq", "contains", "startsWith", "gt", "lt", "gte", "lte", "between", "in"] as const;
