/** Automatic Hue transport may recover only these known stream failures. */
module.exports = Object.freeze({
  hue_entertainment_area_busy: "music_hue_area_rest_fallback",
  hue_entertainment_bridge_busy: "music_hue_local_rest_fallback",
  hue_entertainment_start_failed: "music_hue_connection_rest_fallback",
  hue_entertainment_area_unavailable: "music_hue_connection_rest_fallback",
  hue_entertainment_session_limit: "music_hue_connection_rest_fallback",
  hue_entertainment_start_timeout: "music_hue_connection_rest_fallback",
  hue_entertainment_socket_error: "music_hue_connection_rest_fallback",
  hue_entertainment_session_closed: "music_hue_connection_rest_fallback",
  hue_entertainment_area_status_unknown: "music_hue_status_rest_fallback",
  hue_entertainment_channel_not_addressable: "music_hue_channel_rest_fallback",
  node_dtls_client_unavailable: "music_hue_connection_rest_fallback",
});
