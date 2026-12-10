'use client'

import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'

function variableValue(element: HTMLElement, name: string) {
  return element.style.getPropertyValue(name).trim() || null
}

const cellAppearanceAttributes = {
  borderColor: {
    default: null,
    parseHTML: (element: HTMLElement) => variableValue(element, '--table-border-color'),
    renderHTML: (attributes: { borderColor?: string | null }) => attributes.borderColor
      ? { style: `--table-border-color: ${attributes.borderColor}` }
      : {},
  },
  borderWidth: {
    default: null,
    parseHTML: (element: HTMLElement) => variableValue(element, '--table-border-width'),
    renderHTML: (attributes: { borderWidth?: string | null }) => attributes.borderWidth
      ? { style: `--table-border-width: ${attributes.borderWidth}` }
      : {},
  },
  borderStyle: {
    default: null,
    parseHTML: (element: HTMLElement) => variableValue(element, '--table-border-style'),
    renderHTML: (attributes: { borderStyle?: string | null }) => attributes.borderStyle
      ? { style: `--table-border-style: ${attributes.borderStyle}` }
      : {},
  },
  backgroundColor: {
    default: null,
    parseHTML: (element: HTMLElement) => element.style.backgroundColor || null,
    renderHTML: (attributes: { backgroundColor?: string | null }) => attributes.backgroundColor
      ? { style: `background-color: ${attributes.backgroundColor}` }
      : {},
  },
  verticalAlign: {
    default: null,
    parseHTML: (element: HTMLElement) => element.style.verticalAlign || null,
    renderHTML: (attributes: { verticalAlign?: string | null }) => attributes.verticalAlign
      ? { style: `vertical-align: ${attributes.verticalAlign}` }
      : {},
  },
}

export const StyledTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...cellAppearanceAttributes,
    }
  },
})

export const StyledTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...cellAppearanceAttributes,
    }
  },
})
