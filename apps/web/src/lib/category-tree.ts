interface TreeNode {
  id: string;
  parentId: string | null;
}

/** Top-level categories in their given order, each followed by its sub-categories. */
export function orderAsTree<Node extends TreeNode>(categories: Node[]): Node[] {
  const parents = categories.filter((category) => category.parentId === null);
  return parents.flatMap((parent) => [parent, ...categories.filter((category) => category.parentId === parent.id)]);
}
