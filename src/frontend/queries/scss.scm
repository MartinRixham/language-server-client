; As the queries of CSS's own grammar colour it.
[(comment) (single_line_comment) (sassdoc_block)] @comment
[(tag_name) (nesting_selector) (universal_selector)] @tag
[(class_name) (id_name) (placeholder_name)] @property
[(property_name) (feature_name) (attribute_name)] @property
(pseudo_element_selector (tag_name) @attribute)
[(function_name) (mixin_name)] @function
(function_statement (name) @function)
(mixin_statement (name) @function)
[
  "@media" "@charset" "@namespace" "@supports" "@keyframes" "@container"
  "@layer" "@scope" "@property" "@font-face" "@page" "@at-root" "@debug"
  "@error" "@extend" "@warn" "@function" "@mixin" "@return" "@else" "@if"
  "@while" "@each" "@for" "@forward" "@import" "@include" "@use"
] @keyword
[(at_keyword) (to) (from) (important) (default) (global) (optional)] @keyword
[(boolean_value) (null_value)] @keyword
(else_if_clause "if" @keyword)
(for_statement ["from" "through"] @keyword)
(each_statement "in" @keyword)
(as_clause "as" @keyword)
(with_clause "with" @keyword)
[(string_value) (color_value)] @string
[(integer_value) (float_value) (unit)] @number
