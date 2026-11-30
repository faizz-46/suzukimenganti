import Markdoc, { type Config, type Node } from '@markdoc/markdoc';
import { href } from './paths';

const assetPattern = /^\/media\/editor\/article-inline\/[a-zA-Z0-9/._-]+\.(?:webp|jpe?g|png|avif)$/;
const safeLink = (url: string) => !url.startsWith('/media/') &&
  (/^https?:\/\//i.test(url) || (/^[/#](?![\\/])/.test(url) && !/[\\\u0000-\u0020]/.test(url)));
const options = {
  nodes: {
    document: {
      ...Markdoc.nodes.document,
      transform: (node: Node, config: Config) => node.transformChildren(config),
    },
    link: {
      ...Markdoc.nodes.link,
      transform(node: Node, config: Config) {
        const { href: url, title } = node.attributes;
        const children = node.transformChildren(config);
        if (typeof url !== 'string' || !safeLink(url)) return children;
        return new Markdoc.Tag('a', { href: url.startsWith('/') ? href(url) : url, ...(title ? { title } : {}) }, children);
      },
    },
  },
};

export function articleBody(content: string | undefined, launch: boolean, inlineApproved: boolean) {
  if (!content?.trim()) return '';
  const node = Markdoc.parse(content);
  for (const child of node.walk()) {
    if (child.type === 'image') {
      const path = child.attributes.src;
      if ((launch && !inlineApproved) || typeof path !== 'string' || !assetPattern.test(path) || path.includes('..')) {
        child.type = 'text';
        child.attributes = { content: child.attributes.alt || '' };
      } else {
        child.attributes.src = href(path);
      }
    }
    if (child.type === 'heading') child.attributes.level = Math.min(4, Math.max(2, child.attributes.level));
  }
  return Markdoc.renderers.html(Markdoc.transform(node, options));
}
