import DOMPurify from 'dompurify';

type VisitorComment = { readonly author: string; readonly body: string };

export function CommentView({ comment }: { readonly comment: VisitorComment }) {
  return <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(comment.body) }} />;
}

export function showAuthor(element: HTMLElement, comment: VisitorComment): void {
  element.textContent = comment.author;
}
