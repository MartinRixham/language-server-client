; Only the blocks: what is inside a line, such as emphasis and links, has a
; grammar of its own.
(atx_heading [
  (atx_h1_marker) (atx_h2_marker) (atx_h3_marker)
  (atx_h4_marker) (atx_h5_marker) (atx_h6_marker)
  (inline)
] @keyword)
(setext_heading [(paragraph) (setext_h1_underline) (setext_h2_underline)] @keyword)
[(fenced_code_block) (indented_code_block)] @string
(info_string) @type
[
  (list_marker_plus) (list_marker_minus) (list_marker_star)
  (list_marker_dot) (list_marker_parenthesis)
  (task_list_marker_checked) (task_list_marker_unchecked)
] @number
(thematic_break) @comment
[(block_quote_marker) (block_continuation)] @comment
(link_reference_definition (link_label) @property)
(link_reference_definition [(link_destination) (link_title)] @string)
