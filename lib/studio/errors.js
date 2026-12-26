// أخطاء الاستوديو: كل خطأ إله code ثابت (للواجهة وللاختبارات) ورسالة مفهومة للمستخدم، وحالة HTTP مالته هنا بمكان واحد
const STATUS = {
  INVALID_INPUT: 400,
  INVALID_FOLDER: 400,
  PATH_OUTSIDE: 403,
  FORBIDDEN: 403,
  FOLDER_NOT_FOUND: 404,
  PROJECT_NOT_FOUND: 404,
  FILE_NOT_FOUND: 404,
  CHAT_NOT_FOUND: 404,
  TEAM_NOT_FOUND: 404,
  REQUEST_NOT_FOUND: 404,
  ISSUE_NOT_FOUND: 404,
  NOTE_NOT_FOUND: 404,
  RUN_NOT_FOUND: 404,
  COPY_NOT_FOUND: 404,
  SKILL_NOT_FOUND: 404,
  REPORT_NOT_FOUND: 404,
  FOLDER_EXISTS: 409,
  NEEDS_TRUST: 409,
  NOT_READY: 409,
  UNMERGED: 409,
  FILE_TOO_LARGE: 413,
  NOT_AN_IMAGE: 415,
  SPEECH_FAILED: 500,
  AGENT_FAILED: 502,
};

class StudioError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.name = 'StudioError';
    this.code = code;
    this.status = STATUS[code] ?? 500;
    if (extra) this.extra = extra;
  }
}

const fail = (code, message, extra) => new StudioError(code, message, extra);

module.exports = { StudioError, fail };
