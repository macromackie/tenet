type VisitorComment = { readonly author: string; readonly body: string };

export function CommentView({ comment }: { readonly comment: VisitorComment }) {
  return <p dangerouslySetInnerHTML={{ __html: comment.body }} />;
}
