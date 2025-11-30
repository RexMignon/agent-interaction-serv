# =================================================================
# Next.js Standalone 打包配置
# 假设你在运行此 makefile 之前，已经运行了 'next build'
# =================================================================

# 定义打包目录
DEPLOY_DIR := ./apps/web/deploy
DELOY_PATH := ./apps/web/
# 定义 Next.js 应用所在的子目录 (如果是 monorepo 结构，通常是 apps/web 或类似)
# 你的脚本假设 server.js 在 DEPLOY_DIR/apps/web/server.js
APP_SUB_DIR := apps/web

.PHONY: all deploy clean

all: deploy


deploy:
	@npm run build
	@echo "🛠️ 正在开始 Next.js 独立部署打包..."

	@rm -rf $(DEPLOY_DIR)
	@mkdir -p $(DEPLOY_DIR)
	@echo "   -> 清理并创建目录: $(DEPLOY_DIR)"

	# 2. 复制 standalone 的基础结构 (包含精简后的 node_modules 和 server.js)
	# 注意: `cp -r .next/standalone/* $(DEPLOY_DIR)/` 会将 apps/web 复制到 deploy/
	@cp -r $(DELOY_PATH).next/standalone/* $(DEPLOY_DIR)/
	@echo "   -> 复制基础 standalone 结构"

	# 3. 注入静态资源 (最关键的一步: server.js 会去同级目录下找 .next/static)
	@mkdir -p $(DEPLOY_DIR)/$(APP_SUB_DIR)/.next/static
	@cp -r $(DELOY_PATH).next/static/* $(DEPLOY_DIR)/$(APP_SUB_DIR)/.next/static/
	@echo "   -> 注入 .next/static 静态资源"

	# 4. 注入 Public 资源 (如果有)
	@if [ -d "public" ]; then \
	  cp -r public $(DEPLOY_DIR)/$(APP_SUB_DIR)/; \
	  echo "   -> 注入 public 资源"; \
	else \
	  echo "   -> 没有 public 资源，跳过"; \
	fi
	@echo "✅ 打包完成！你的完整包在 '$(DEPLOY_DIR)' 文件夹。"


clean:
	@echo "🧹 正在清理部署目录: $(DEPLOY_DIR)"
	@rm -rf $(DEPLOY_DIR)
	@echo "🧹 清理完成。"