(comment) @comment
[
  "FROM" "AS" "RUN" "CMD" "LABEL" "EXPOSE" "ENV" "ADD" "COPY" "ENTRYPOINT"
  "VOLUME" "USER" "WORKDIR" "ARG" "ONBUILD" "STOPSIGNAL" "HEALTHCHECK" "SHELL"
  "MAINTAINER" "CROSS_BUILD"
] @keyword
(image_name) @type
[(image_tag) (image_digest)] @number
(image_alias) @type
[(double_quoted_string) (single_quoted_string) (json_string) (heredoc_block)] @string
(expansion) @property
(arg_instruction . (unquoted_string) @property)
(env_pair . (unquoted_string) @property)
(label_pair . (unquoted_string) @property)
(expose_port) @number
(param) @property
