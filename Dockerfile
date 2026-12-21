# Agent Lab بكونتينر. التشغيل والشرح: قسم Docker بالـ README، والمنافذ والمجلدات بـ compose.yaml

# الواجهة تنبني بمرحلة وحدها، فمكتبات البناء ما تدخل بالنسخة الأخيرة
FROM node:24-trixie AS web
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web ./
RUN npm run build

# النسخة الكاملة مو slim: بيها git و python و make و gcc، والـ Agent يحتاجها حتى يشغّل مشاريعك
FROM node:24-trixie
WORKDIR /app
COPY package.json package-lock.json ./
# npm ينزّل Claude مرتين (glibc و musl، كل وحدة 330 ميغا) وهنا نحتاج الأولى بس. و claude يصير أمر حتى تسجل دخولك منه.
# safe.directory: مجلدات جهازك تبين بالكونتينر باسم مالك ثاني، و git يرفضها بدون هذا
RUN npm ci --omit=dev --no-audit --no-fund \
  && rm -rf node_modules/@anthropic-ai/claude-agent-sdk-*-musl \
  && ln -s /app/node_modules/@anthropic-ai/claude-agent-sdk-linux-*/claude /usr/local/bin/claude \
  && git config --system --add safe.directory '*'
COPY server.js ./
COPY lib lib
COPY speech speech
COPY --from=web /app/web/dist web/dist
# مكتبة الكلام تتنزل من البرنامج نفسه لما تحتاجها، فمجلدها لازم يكون لنفس المستخدم
RUN install -d -o node -g node speech/node_modules /home/node/projects

# كل شي ينحفظ بالمجلد الرئيسي (volume): دخول Claude، والجلسات، والنسخ المعزولة، وبيانات البرنامج، وأي أداة تنصبها بـ npm i -g.
# AGENT_LAB_BIND: داخل الكونتينر بس. اللي ينفتح على جهازك يحدده compose.yaml
ENV NODE_ENV=production \
    AGENT_LAB_BIND=0.0.0.0 \
    AGENT_LAB_HOME=/home/node/.agent-lab/data \
    NPM_CONFIG_PREFIX=/home/node/.npm-global \
    PATH=/home/node/.npm-global/bin:$PATH
USER node
CMD ["node", "server.js"]
