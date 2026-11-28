/**
 * 《瓦磘溝探索之旅》遊戲核心引擎
 * 負責場景切換、角色對話打字機效果、各類互動關卡與證書生成
 */

class GameEngine {
    constructor(storyData) {
        this.story = storyData;
        this.currentChapterIndex = 0;
        this.currentSceneIndex = 0;
        this.collectedFragments = new Set();
        this.playerName = "雙和小探險家";
        this.selectedPromises = [];

        // 對話打字機狀態
        this.isTyping = false;
        this.typewriterTimer = null;
        this.currentFullText = "";

        // 任務狀態暫存
        this.huntProgress = {
            historyObjects: new Set(),
            creatures: new Set(),
            trashes: new Set(),
            knowledgeCards: new Set()
        };

        // DOM 元素引用快取
        this.dom = {};
    }

    // 初始化並掛載 DOM 節點
    init() {
        this.cacheDOM();
        this.bindEvents();
        this.loadProgress();
        this.renderHUD();
        this.syncHudOffset();
        window.addEventListener("resize", () => this.syncHudOffset());
    }

    syncHudOffset() {
        const hud = document.querySelector(".game-hud");
        if (hud && this.dom.gameScreen) {
            const height = Math.ceil(hud.getBoundingClientRect().height);
            this.dom.gameScreen.style.setProperty("--hud-block", `${height}px`);
        }
    }

    setMinigameOpen(open) {
        if (!this.dom.gameScreen) return;
        this.dom.gameScreen.classList.toggle("minigame-open", !!open);
        if (open) this.syncHudOffset();
    }

    announce(message) {
        const live = document.getElementById("dialogue-live");
        if (!live || message == null) return;
        const text = String(message).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        live.textContent = "";
        window.setTimeout(() => {
            live.textContent = text;
        }, 30);
    }

    makeKeyboardButton(el, onActivate) {
        if (!el) return;
        el.setAttribute("role", "button");
        el.tabIndex = 0;
        const run = (event) => onActivate(event);
        el.addEventListener("click", run);
        el.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                run(event);
            }
        });
    }

    isFocusable(el) {
        if (!el || el.disabled) return false;
        if (el.getAttribute("aria-disabled") === "true") return false;
        return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    }

    getModalFocusables() {
        const dialog = this.dom.modalOverlay && this.dom.modalOverlay.querySelector(".modal-container");
        if (!dialog) return [];
        return [...dialog.querySelectorAll("button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])")]
            .filter((el) => this.isFocusable(el));
    }

    trapModalFocus(event) {
        const items = this.getModalFocusables();
        if (!items.length) {
            event.preventDefault();
            return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        const inside = this.dom.modalOverlay.contains(active);
        if (event.shiftKey && (active === first || !inside)) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (active === last || !inside)) {
            event.preventDefault();
            first.focus();
        }
    }

    // 快取主要 DOM 元素
    cacheDOM() {
        this.dom = {
            app: document.getElementById("game-app"),
            startScreen: document.getElementById("start-screen"),
            gameScreen: document.getElementById("game-screen"),
            stageBackground: document.getElementById("stage-background"),
            stageCharacters: document.getElementById("stage-characters"),
            interactionArea: document.getElementById("interaction-area"),
            dialogueBox: document.getElementById("dialogue-box"),
            speakerAvatar: document.getElementById("speaker-avatar"),
            speakerName: document.getElementById("speaker-name"),
            speakerTitle: document.getElementById("speaker-title"),
            speakerCatchphrase: document.getElementById("speaker-catchphrase"),
            dialogueText: document.getElementById("dialogue-text"),
            btnNextDialogue: document.getElementById("btn-next-dialogue"),
            // HUD
            chapterBadge: document.getElementById("hud-chapter-badge"),
            chapterTitle: document.getElementById("hud-chapter-title"),
            missionDesc: document.getElementById("hud-mission-desc"),
            fragmentSlots: {
                history_stone: document.getElementById("slot-history_stone"),
                ecology_leaf: document.getElementById("slot-ecology_leaf"),
                protection_water: document.getElementById("slot-protection_water")
            },
            btnMute: document.getElementById("btn-mute"),
            btnRestart: document.getElementById("btn-restart"),
            btnChapters: document.getElementById("btn-chapters"),
            // 彈跳視窗
            modalOverlay: document.getElementById("modal-overlay"),
            modalContent: document.getElementById("modal-content")
        };
    }

    // 綁定基礎事件
    bindEvents() {
        // 對話框點擊：若在打字中則立即完成，若已完成則觸發下一句
        if (this.dom.dialogueBox) {
            this.dom.dialogueBox.addEventListener("click", () => {
                if (this.isTyping) {
                    this.finishTypewriterImmediately();
                } else {
                    this.handleNextDialogue();
                }
            });
        }

        // 下一頁按鈕
        if (this.dom.btnNextDialogue) {
            this.dom.btnNextDialogue.addEventListener("click", (e) => {
                e.stopPropagation();
                if (this.isTyping) {
                    this.finishTypewriterImmediately();
                } else {
                    this.handleNextDialogue();
                }
            });
        }

        // 靜音按鈕
        if (this.dom.btnMute) {
            this.dom.btnMute.addEventListener("click", () => {
                const isMuted = audioMgr.toggleMute();
                this.updateMuteButton(isMuted);
            });
        }

        // 重新開始（自訂對話框，避免原生 confirm 在全螢幕時不一致）
        if (this.dom.btnRestart) {
            this.dom.btnRestart.addEventListener("click", () => {
                this.showModal(`
                    <div class="confirm-dialog">
                        <h3>重新開始？</h3>
                        <p class="confirm-copy">確定要重新開始瓦磘溝探索之旅嗎？這將會重設當前進度。</p>
                        <div class="cert-actions">
                            <button type="button" id="btn-confirm-restart" class="btn-primary">確定重設</button>
                            <button type="button" id="btn-cancel-restart" class="btn-secondary">取消</button>
                        </div>
                    </div>
                `, () => {
                    const yes = document.getElementById("btn-confirm-restart");
                    const no = document.getElementById("btn-cancel-restart");
                    if (yes) {
                        yes.addEventListener("click", () => {
                            this.closeModal();
                            this.resetGame();
                        });
                    }
                    if (no) {
                        no.addEventListener("click", () => this.closeModal());
                        no.focus();
                    }
                });
            });
        }

        // 章節選單
        if (this.dom.btnChapters) {
            this.dom.btnChapters.addEventListener("click", () => {
                this.showChapterSelectModal();
            });
        }

        // 鍵盤：空白鍵推進對話；彈窗內 Tab 圈住、Esc 關閉
        window.addEventListener("keydown", (e) => {
            const modalOpen = this.dom.modalOverlay && this.dom.modalOverlay.classList.contains("active");
            if (modalOpen && e.key === "Escape") {
                e.preventDefault();
                this.closeModal();
                return;
            }
            if (modalOpen && e.key === "Tab") {
                this.trapModalFocus(e);
                return;
            }
            if (e.code === "Space" && this.dom.gameScreen && !this.dom.gameScreen.classList.contains("hidden")) {
                const active = document.activeElement;
                const tag = active ? active.tagName : "";
                const role = active ? active.getAttribute("role") : "";
                if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A" || role === "button") {
                    return;
                }
                if (!modalOpen) {
                    e.preventDefault();
                    if (this.isTyping) {
                        this.finishTypewriterImmediately();
                    } else {
                        this.handleNextDialogue();
                    }
                }
            }
        });
    }

    // 讀取進度
    loadProgress() {
        try {
            const saved = localStorage.getItem("river_game_progress");
            if (saved) {
                const data = JSON.parse(saved);
                this.currentChapterIndex = data.chapterIndex || 0;
                this.currentSceneIndex = data.sceneIndex || 0;
                this.collectedFragments = new Set(data.fragments || []);
                this.playerName = data.playerName || "雙和小探險家";
            }
        } catch (e) {
            console.warn("進度讀取失敗：", e);
        }
        this.updateMuteButton(audioMgr.isMuted);
    }

    // 儲存進度
    saveProgress() {
        try {
            const data = {
                chapterIndex: this.currentChapterIndex,
                sceneIndex: this.currentSceneIndex,
                fragments: Array.from(this.collectedFragments),
                playerName: this.playerName
            };
            localStorage.setItem("river_game_progress", JSON.stringify(data));
        } catch (e) {
            console.warn("進度儲存失敗：", e);
        }
    }

    // 重設遊戲
    resetGame() {
        localStorage.removeItem("river_game_progress");
        this.currentChapterIndex = 0;
        this.currentSceneIndex = 0;
        this.collectedFragments.clear();
        this.huntProgress = {
            historyObjects: new Set(),
            creatures: new Set(),
            trashes: new Set(),
            knowledgeCards: new Set()
        };
        this.renderHUD();
        this.startChapter(0);
    }

    // 更新靜音按鈕外觀
    updateMuteButton(isMuted) {
        if (this.dom.btnMute) {
            this.dom.btnMute.innerHTML = isMuted ? "🔇 靜音" : "🎵 音樂";
            this.dom.btnMute.classList.toggle("btn-muted", isMuted);
            this.dom.btnMute.title = isMuted ? "音樂已關閉（點擊開啟）" : "音樂播放中（點擊關閉）";
        }
        const btnStartMute = document.getElementById("btn-start-mute");
        if (btnStartMute) {
            btnStartMute.textContent = isMuted ? "🔇" : "🎵";
            btnStartMute.title = isMuted ? "音樂已關閉（點擊開啟）" : "音樂播放中（點擊關閉）";
        }
    }

    // 開始遊戲（從封面點擊「開始探索」）
    startGame() {
        audioMgr.playWaterDrop();
        // 進入序章時播放對應背景音樂
        audioMgr.playBGMForChapter("ch0");

        if (this.dom.startScreen) {
            this.dom.startScreen.classList.add("fade-out");
            setTimeout(() => {
                this.dom.startScreen.classList.add("hidden");
                this.dom.gameScreen.classList.remove("hidden");
                this.dom.gameScreen.classList.add("fade-in");
                this.startChapter(this.currentChapterIndex, this.currentSceneIndex);
            }, 600);
        }
    }

    // 開始指定章節與場景
    startChapter(chapIndex, sceneIndex = 0) {
        this.currentChapterIndex = Math.min(Math.max(0, chapIndex), this.story.chapters.length - 1);
        this.currentSceneIndex = sceneIndex;
        const chapter = this.story.chapters[this.currentChapterIndex];

        // 依章節自動切換並循環播放對應的背景音樂
        if (typeof audioMgr !== "undefined" && audioMgr) {
            audioMgr.playBGMForChapter(chapter.id);
        }

        // 更新背景樣式
        if (this.dom.stageBackground) {
            this.dom.stageBackground.className = `stage-background ${chapter.bgClass}`;
        }

        this.renderHUD();
        this.saveProgress();
        this.renderCurrentScene();
    }

    // 更新頂部 HUD 狀態
    renderHUD() {
        const chapter = this.story.chapters[this.currentChapterIndex];
        if (this.dom.chapterBadge) this.dom.chapterBadge.textContent = chapter.number;
        if (this.dom.chapterTitle) this.dom.chapterTitle.textContent = chapter.title;
        if (this.dom.missionDesc) this.dom.missionDesc.textContent = chapter.mission;

        // 更新記憶碎片狀態
        this.story.fragments.forEach(frag => {
            const slot = this.dom.fragmentSlots[frag.id];
            if (slot) {
                const isCollected = this.collectedFragments.has(frag.id);
                slot.classList.toggle("collected", isCollected);
                slot.title = isCollected ? `已解鎖【${frag.name}】：${frag.description}` : `未解鎖【${frag.name}】（第${frag.chapter}章）`;
            }
        });
    }

    // 取得當前場景資料
    getCurrentScene() {
        const chapter = this.story.chapters[this.currentChapterIndex];
        return chapter.scenes[this.currentSceneIndex];
    }

    // 渲染當前場景
    renderCurrentScene() {
        const scene = this.getCurrentScene();
        if (!scene) return;

        // 清空互動區塊
        if (this.dom.interactionArea) {
            this.dom.interactionArea.innerHTML = "";
            this.dom.interactionArea.classList.add("hidden");
            this.setMinigameOpen(false);
        }

        // 渲染立繪角色
        this.renderStageCharacters(scene.speaker);

        // 渲染對話框
        this.renderDialogue(scene);

        // 如果該場景包含特定互動任務，在打字結束後或立即掛載
        if (scene.interaction) {
            this.setupInteraction(scene.interaction);
        }
    }

    // 取得說話者對應的角色立繪素材路徑（主角不會有）
    getCharacterAsset(speakerId) {
        if (!speakerId || speakerId === "narrator" || speakerId === "player") {
            return null; // 主角與旁白不顯示立繪
        }

        const chapter = this.story.chapters[this.currentChapterIndex];
        const isChapter4Clean = (chapter.id === "ch4" && this.currentSceneIndex >= 2);

        if (speakerId === "water_drop") {
            return "character/小水滴.webp";
        } else if (speakerId === "river_grandpa") {
            return "character/河伯伯.webp";
        } else if (speakerId === "egret") {
            return "character/小白鷺.webp";
        } else if (speakerId === "mud_monster") {
            return isChapter4Clean ? "character/泥土精靈.webp" : "character/醜泥怪.webp";
        }
        return null;
    }

    // 渲染舞台角色立繪（角色講話時用相應素材疊在背景上，主角不會有）
    renderStageCharacters(speakerId) {
        if (!this.dom.stageCharacters) return;

        const assetSrc = this.getCharacterAsset(speakerId);
        if (!assetSrc) {
            // 若為旁白或主角講話，舞台不顯示立繪
            this.dom.stageCharacters.innerHTML = "";
            return;
        }

        const chapter = this.story.chapters[this.currentChapterIndex];
        const isChapter4Clean = (chapter.id === "ch4" && this.currentSceneIndex >= 2);
        let charName = "角色";
        if (speakerId === "water_drop") charName = "小水滴";
        else if (speakerId === "river_grandpa") charName = "河爺爺";
        else if (speakerId === "egret") charName = "小白鷺";
        else if (speakerId === "mud_monster") charName = isChapter4Clean ? "泥土守護精靈" : "醜泥怪";

        this.dom.stageCharacters.innerHTML = `
            <div class="vn-character-wrapper fade-in">
                <img src="${encodeURI(assetSrc)}" class="vn-character-sprite char-${speakerId}" alt="${charName}" />
            </div>
        `;
    }

    // 渲染對話打字機效果
    renderDialogue(scene) {
        const speaker = this.story.characters[scene.speaker] || this.story.characters.narrator;
        const chapter = this.story.chapters[this.currentChapterIndex];
        const isChapter4Clean = (chapter.id === "ch4" && this.currentSceneIndex >= 2);

        // 設定角色資訊
        if (this.dom.speakerName) {
            this.dom.speakerName.textContent = (scene.speaker === "mud_monster" && isChapter4Clean) ? "泥土守護精靈" : speaker.name;
            this.dom.speakerName.style.color = speaker.color;
        }
        if (this.dom.speakerTitle) {
            this.dom.speakerTitle.textContent = (scene.speaker === "mud_monster" && isChapter4Clean) ? "瓦磘溝巡邏提醒員" : speaker.title;
        }
        if (this.dom.speakerCatchphrase) {
            this.dom.speakerCatchphrase.textContent = speaker.catchphrase ? `「${speaker.catchphrase}」` : "";
        }
        if (this.dom.speakerAvatar) {
            const assetSrc = this.getCharacterAsset(scene.speaker);
            if (assetSrc) {
                this.dom.speakerAvatar.innerHTML = `<img src="${encodeURI(assetSrc)}" class="dialogue-avatar-img" alt="${speaker.name}" />`;
            } else {
                this.dom.speakerAvatar.innerHTML = `<span class="dialogue-avatar-icon">📖</span>`;
            }
        }

        // 開始打字機文字呈現
        this.currentFullText = scene.text || "";
        this.startTypewriter(this.currentFullText, () => {
            // 如果此場景有互動任務，在打字結束時展開互動面板
            if (scene.interaction && this.dom.interactionArea) {
                this.dom.interactionArea.classList.remove("hidden");
                this.dom.interactionArea.classList.add("fade-in");
                this.setMinigameOpen(true);
            }
        });
    }

    // 打字機動畫
    startTypewriter(text, onComplete) {
        if (this.typewriterTimer) {
            clearInterval(this.typewriterTimer);
        }

        this.isTyping = true;
        let charIndex = 0;
        this.dom.dialogueText.textContent = "";
        if (this.dom.btnNextDialogue) {
            this.dom.btnNextDialogue.style.opacity = "0.3";
        }

        this.typewriterTimer = setInterval(() => {
            if (charIndex < text.length) {
                this.dom.dialogueText.textContent += text.charAt(charIndex);
                charIndex++;
                // 偶爾發出極低微水聲節奏
                if (charIndex % 12 === 0) {
                    audioMgr.playWaterDrop();
                }
            } else {
                this.finishTypewriterImmediately();
                if (onComplete) onComplete();
            }
        }, 32);
    }

    // 立即完成當前對話文字
    finishTypewriterImmediately() {
        if (this.typewriterTimer) {
            clearInterval(this.typewriterTimer);
            this.typewriterTimer = null;
        }
        this.isTyping = false;
        if (this.dom.dialogueText) {
            this.dom.dialogueText.textContent = this.currentFullText;
        }
        if (this.dom.btnNextDialogue) {
            this.dom.btnNextDialogue.style.opacity = "1";
        }
        const speakerLabel = this.dom.speakerName ? this.dom.speakerName.textContent : "";
        if (this.currentFullText) {
            this.announce(`${speakerLabel}。${this.currentFullText}`);
        }

        const scene = this.getCurrentScene();
        if (scene && scene.interaction && this.dom.interactionArea) {
            this.dom.interactionArea.classList.remove("hidden");
            this.dom.interactionArea.classList.add("fade-in");
            this.setMinigameOpen(true);
        }
    }

    // 處理下一句對話
    handleNextDialogue() {
        const scene = this.getCurrentScene();
        if (!scene) return;

        // 如果場景有未完成的互動任務，提示玩家完成該任務
        if (scene.interaction && !this.isInteractionFinished(scene.interaction)) {
            audioMgr.playHint();
            this.shakeElement(this.dom.interactionArea);
            return;
        }

        audioMgr.playWaterDrop();

        // 檢查是否通關大結局
        if (scene.isGameCompleted) {
            this.showCertificateModal();
            return;
        }

        // 檢查是否切換下一章
        if (scene.nextChapter) {
            this.advanceToNextChapter(scene.nextChapter);
            return;
        }

        // 前進下一個場景
        const chapter = this.story.chapters[this.currentChapterIndex];
        if (this.currentSceneIndex < chapter.scenes.length - 1) {
            this.currentSceneIndex++;
            this.saveProgress();
            this.renderCurrentScene();
        } else {
            // 章節結束，如果有對應的記憶碎片獎勵且尚未獲得，給予榮譽彈窗！
            if (chapter.rewardFragment && !this.collectedFragments.has(chapter.rewardFragment)) {
                this.unlockFragment(chapter.rewardFragment, () => {
                    this.advanceToNextChapter();
                });
            } else {
                this.advanceToNextChapter();
            }
        }
    }

    // 推進到下一個章節
    advanceToNextChapter(targetChapterId = null) {
        let nextIndex = this.currentChapterIndex + 1;
        if (targetChapterId) {
            const foundIdx = this.story.chapters.findIndex(c => c.id === targetChapterId);
            if (foundIdx !== -1) nextIndex = foundIdx;
        }

        if (nextIndex < this.story.chapters.length) {
            this.currentChapterIndex = nextIndex;
            this.currentSceneIndex = 0;
            this.startChapter(this.currentChapterIndex, 0);
        } else {
            this.showCertificateModal();
        }
    }

    // 檢查互動是否已完成
    isInteractionFinished(interaction) {
        if (!interaction) return true;
        return !!interaction._isCompleted;
    }

    // 解鎖記憶碎片並播放特效彈窗
    unlockFragment(fragmentId, onContinue) {
        const frag = this.story.fragments.find(f => f.id === fragmentId);
        if (!frag) {
            if (onContinue) onContinue();
            return;
        }

        this.collectedFragments.add(fragmentId);
        this.saveProgress();
        this.renderHUD();
        audioMgr.playFragmentUnlock();

        // HUD 碎片槽收集特效
        const slot = this.dom.fragmentSlots[fragmentId];
        if (slot) {
            slot.classList.add("just-collected");
            setTimeout(() => slot.classList.remove("just-collected"), 700);
        }

        // 彈跳解鎖視窗
        this.showModal(`
            <div class="fragment-unlock-modal">
                <div class="fragment-burst-glow"></div>
                <div class="fragment-big-icon" style="color: ${frag.color}">${frag.icon}</div>
                <h2 class="fragment-title">尋獲記憶碎片！【${frag.name}】</h2>
                <div class="fragment-badge-title">榮獲成就：${frag.titleReward}</div>
                <p class="fragment-desc">${frag.description}</p>
                <button id="btn-fragment-continue" class="btn-primary btn-large">繼續冒險！</button>
            </div>
        `, () => {
            const btn = document.getElementById("btn-fragment-continue");
            if (btn) {
                btn.addEventListener("click", () => {
                    this.closeModal();
                    if (onContinue) onContinue();
                });
            }
        });
    }

    // ==========================================
    // 互動任務派發器
    // ==========================================
    setupInteraction(interaction) {
        if (!this.dom.interactionArea) return;
        this.dom.interactionArea.innerHTML = "";

        switch (interaction.type) {
            case "choice":
                this.renderChoiceInteraction(interaction);
                break;
            case "quiz":
                this.renderQuizInteraction(interaction);
                break;
            case "object_hunt":
                this.renderObjectHuntInteraction(interaction);
                break;
            case "quiz_sequence":
                this.renderQuizSequenceInteraction(interaction);
                break;
            case "creature_hunt":
                this.renderCreatureHuntInteraction(interaction);
                break;
            case "trash_cleanup":
                this.renderTrashCleanupInteraction(interaction);
                break;
            case "knowledge_cards":
                this.renderKnowledgeCardsInteraction(interaction);
                break;
            case "crisis_scenarios":
                this.renderCrisisScenariosInteraction(interaction);
                break;
            case "pledge_certificate":
                this.renderPledgeCertificateInteraction(interaction);
                break;
            default:
                break;
        }
    }

    // 1. 一般對話選項
    renderChoiceInteraction(interaction) {
        const container = document.createElement("div");
        container.className = "interaction-panel panel-choice";
        container.innerHTML = `<div class="interaction-prompt">${interaction.prompt}</div>`;

        const btnGroup = document.createElement("div");
        btnGroup.className = "choice-buttons";

        interaction.options.forEach(opt => {
            const btn = document.createElement("button");
            btn.className = "btn-choice";
            btn.textContent = opt.text;
            btn.addEventListener("click", () => {
                audioMgr.playWaterDrop();
                interaction._isCompleted = true;
                // 若選項有即時回應文本，切換顯示
                if (opt.responseText) {
                    this.renderDialogue({
                        speaker: opt.responseSpeaker || "water_drop",
                        text: opt.responseText
                    });
                    this.renderStageCharacters(opt.responseSpeaker || "water_drop");
                }
                btnGroup.querySelectorAll("button").forEach(b => b.disabled = true);
                btn.classList.add("selected");
                setTimeout(() => {
                    this.handleNextDialogue();
                }, 1400);
            });
            btnGroup.appendChild(btn);
        });

        container.appendChild(btnGroup);
        this.dom.interactionArea.appendChild(container);
    }

    // 2. 單一測驗題（例：瓦磘溝地理常識）
    renderQuizInteraction(interaction) {
        const container = document.createElement("div");
        container.className = "interaction-panel panel-quiz";
        container.innerHTML = `
            <div class="interaction-prompt">💡 ${interaction.question}</div>
            <div id="quiz-feedback" class="quiz-feedback hidden"></div>
        `;

        const btnGroup = document.createElement("div");
        btnGroup.className = "choice-buttons";

        interaction.options.forEach(opt => {
            const btn = document.createElement("button");
            btn.className = "btn-choice";
            btn.textContent = opt.text;
            btn.addEventListener("click", () => {
                const feedbackEl = container.querySelector("#quiz-feedback");
                if (opt.correct) {
                    audioMgr.playCorrect();
                    interaction._isCompleted = true;
                    btn.classList.add("correct");
                    feedbackEl.className = "quiz-feedback correct-feedback fade-in";
                    feedbackEl.innerHTML = `🎉 ${interaction.correctFeedback}`;
                    this.announce(feedbackEl.textContent);
                    btnGroup.querySelectorAll("button").forEach(b => b.disabled = true);
                    setTimeout(() => {
                        this.handleNextDialogue();
                    }, 1800);
                } else {
                    audioMgr.playHint();
                    btn.classList.add("hint");
                    feedbackEl.className = "quiz-feedback hint-feedback fade-in";
                    feedbackEl.innerHTML = `💭 ${interaction.hintFeedback}`;
                    this.announce(feedbackEl.textContent);
                }
            });
            btnGroup.appendChild(btn);
        });

        container.appendChild(btnGroup);
        this.dom.interactionArea.appendChild(container);
    }

    // 3. 第一章：歷史物件尋寶
    renderObjectHuntInteraction(interaction) {
        const container = document.createElement("div");
        container.className = "interaction-panel panel-hunt";
        container.innerHTML = `
            <div class="hunt-header">
                <span class="hunt-instruction">${interaction.instruction}</span>
                <span id="hunt-counter" class="hunt-counter">已探索：0 / ${interaction.items.length}</span>
            </div>
            <div class="historical-canvas">
                ${interaction.items.map(item => `
                    <div class="hunt-hotspot" data-id="${item.id}" aria-label="${item.name}" style="left: ${item.x}%; top: ${item.y}%;">
                        <div class="hotspot-pulse"></div>
                        <div class="hotspot-icon">${item.icon}</div>
                        <div class="hotspot-label">${item.name}</div>
                    </div>
                `).join("")}
            </div>
            <div id="hunt-detail-box" class="hunt-detail-box hidden"></div>
        `;

        const counterEl = container.querySelector("#hunt-counter");
        const detailBox = container.querySelector("#hunt-detail-box");
        const hotspots = container.querySelectorAll(".hunt-hotspot");

        hotspots.forEach(spot => {
            this.makeKeyboardButton(spot, () => {
                const itemId = spot.getAttribute("data-id");
                const item = interaction.items.find(i => i.id === itemId);
                if (!item) return;

                audioMgr.playWaterDrop();
                this.huntProgress.historyObjects.add(itemId);
                spot.classList.add("discovered");
                spot.tabIndex = -1;
                spot.setAttribute("aria-disabled", "true");

                counterEl.textContent = `已探索：${this.huntProgress.historyObjects.size} / ${interaction.items.length}`;

                detailBox.className = "hunt-detail-box fade-in";
                detailBox.innerHTML = `
                    <div class="detail-icon">${item.icon}</div>
                    <div class="detail-content">
                        <strong>${item.title}</strong>
                        <p>${item.desc}</p>
                    </div>
                `;

                if (this.huntProgress.historyObjects.size === interaction.items.length) {
                    audioMgr.playCorrect();
                    interaction._isCompleted = true;
                    setTimeout(() => {
                        detailBox.innerHTML += `
                            <div class="all-cleared-msg">
                                ✨ 太棒了！四個歷史線索全數解開！
                                <button id="btn-hunt-continue" class="btn-primary" style="margin-top: 10px; width: 100%;">完成探索，繼續冒險 ➔</button>
                            </div>`;
                        const btnCont = detailBox.querySelector("#btn-hunt-continue");
                        if (btnCont) {
                            btnCont.addEventListener("click", () => {
                                this.handleNextDialogue();
                            });
                        }
                    }, 400);
                }
            });
        });

        this.dom.interactionArea.appendChild(container);
    }

    // 4. 第一章：時光記憶三道配對連題
    renderQuizSequenceInteraction(interaction) {
        let currentQuizIndex = 0;
        const container = document.createElement("div");
        container.className = "interaction-panel panel-quiz-seq";

        const renderSingleQuiz = () => {
            const quiz = interaction.quizzes[currentQuizIndex];
            container.innerHTML = `
                <div class="quiz-seq-progress">進度：第 ${currentQuizIndex + 1} 題 / 共 ${interaction.quizzes.length} 題</div>
                <div class="interaction-prompt">${quiz.q}</div>
                <div id="seq-feedback" class="quiz-feedback hidden"></div>
                <div class="choice-buttons" id="seq-options"></div>
            `;

            const optContainer = container.querySelector("#seq-options");
            const feedbackEl = container.querySelector("#seq-feedback");

            quiz.options.forEach(opt => {
                const btn = document.createElement("button");
                btn.className = "btn-choice";
                btn.textContent = opt.text;
                btn.addEventListener("click", () => {
                    if (opt.correct) {
                        audioMgr.playCorrect();
                        btn.classList.add("correct");
                        feedbackEl.className = "quiz-feedback correct-feedback fade-in";
                        feedbackEl.innerHTML = `🎉 ${quiz.feedbackCorrect}`;
                        this.announce(feedbackEl.textContent);
                        optContainer.querySelectorAll("button").forEach(b => b.disabled = true);

                        setTimeout(() => {
                            if (currentQuizIndex < interaction.quizzes.length - 1) {
                                currentQuizIndex++;
                                renderSingleQuiz();
                            } else {
                                interaction._isCompleted = true;
                                this.handleNextDialogue();
                            }
                        }, 1500);
                    } else {
                        audioMgr.playHint();
                        btn.classList.add("hint");
                        feedbackEl.className = "quiz-feedback hint-feedback fade-in";
                        feedbackEl.innerHTML = `💭 ${quiz.feedbackHint}`;
                        this.announce(feedbackEl.textContent);
                    }
                });
                optContainer.appendChild(btn);
            });
        };

        renderSingleQuiz();
        this.dom.interactionArea.appendChild(container);
    }

    // 5. 第二章：生態尋寶（六種生物圖鑑）
    renderCreatureHuntInteraction(interaction) {
        const container = document.createElement("div");
        container.className = "interaction-panel panel-creatures";
        container.innerHTML = `
            <div class="hunt-header">
                <span class="hunt-instruction">${interaction.instruction}</span>
                <span id="creature-counter" class="hunt-counter">發現動植物：0 / ${interaction.creatures.length}</span>
            </div>
            <div class="creature-grid">
                ${interaction.creatures.map(c => `
                    <div class="creature-card" data-id="${c.id}" aria-label="${c.name}，${c.role}">
                        <div class="creature-card-icon">${c.icon}</div>
                        <div class="creature-card-name">${c.name}</div>
                        <div class="creature-card-role">${c.role}</div>
                        <div class="creature-check-badge">✓</div>
                    </div>
                `).join("")}
            </div>
            <div id="creature-interaction-modal" class="creature-modal hidden"></div>
        `;

        const counterEl = container.querySelector("#creature-counter");
        const cards = container.querySelectorAll(".creature-card");
        const modalArea = container.querySelector("#creature-interaction-modal");

        cards.forEach(card => {
            this.makeKeyboardButton(card, () => {
                const cId = card.getAttribute("data-id");
                const creature = interaction.creatures.find(c => c.id === cId);
                if (!creature) return;

                audioMgr.playWaterDrop();

                // 展開該生物的互動考驗
                modalArea.className = "creature-modal fade-in";
                modalArea.innerHTML = `
                    <div class="creature-popup-inner">
                        <div class="popup-icon">${creature.icon}</div>
                        <h3>【${creature.name}】的小提問</h3>
                        <p class="popup-role">${creature.role}</p>
                        <p class="popup-question">${creature.question}</p>
                        <div class="choice-buttons">
                            ${creature.options.map(opt => `
                                <button class="btn-choice opt-creature" data-correct="${opt.correct}">${opt.text}</button>
                            `).join("")}
                        </div>
                        <div class="creature-feedback hidden"></div>
                    </div>
                `;

                const firstCreatureOption = modalArea.querySelector(".opt-creature");
                if (firstCreatureOption) firstCreatureOption.focus();

                modalArea.querySelectorAll(".opt-creature").forEach(btn => {
                    btn.addEventListener("click", () => {
                        const isCorrect = btn.getAttribute("data-correct") === "true";
                        const feedback = modalArea.querySelector(".creature-feedback");

                        if (isCorrect) {
                            audioMgr.playCorrect();
                            btn.classList.add("correct");
                            feedback.className = "creature-feedback correct-feedback fade-in";
                            feedback.innerHTML = `💚 ${creature.feedback}`;
                            this.announce(feedback.textContent);

                            this.huntProgress.creatures.add(cId);
                            card.classList.add("collected");
                            counterEl.textContent = `發現動植物：${this.huntProgress.creatures.size} / ${interaction.creatures.length}`;

                            setTimeout(() => {
                                modalArea.className = "creature-modal hidden";
                                if (this.huntProgress.creatures.size === interaction.creatures.length) {
                                    audioMgr.playCorrect();
                                    interaction._isCompleted = true;
                                    setTimeout(() => {
                                        this.handleNextDialogue();
                                    }, 800);
                                }
                            }, 1400);
                        } else {
                            audioMgr.playHint();
                            btn.classList.add("hint");
                            feedback.className = "creature-feedback hint-feedback fade-in";
                            feedback.innerHTML = "💭 記得野生動植物需要我們靜靜尊重與愛護喔，再選一次看看！";
                            this.announce(feedback.textContent);
                        }
                    });
                });
            });
        });

        this.dom.interactionArea.appendChild(container);
    }

    // 6. 第二章：外來垃圾清理
    renderTrashCleanupInteraction(interaction) {
        const container = document.createElement("div");
        container.className = "interaction-panel panel-trash";
        container.innerHTML = `
            <div class="hunt-header">
                <span class="hunt-instruction">${interaction.instruction}</span>
                <span id="trash-counter" class="hunt-counter">已清理：0 / ${interaction.trashes.length}</span>
            </div>
            <div class="trash-scene-area">
                ${interaction.trashes.map((t, idx) => `
                    <div class="trash-item trash-pos-${idx + 1}" data-id="${t.id}" aria-label="清理${t.name}">
                        <div class="trash-icon-wrap">${t.icon}</div>
                        <span class="trash-tag">${t.name}</span>
                    </div>
                `).join("")}
            </div>
            <div id="trash-info-box" class="trash-info-box hidden"></div>
        `;

        const counterEl = container.querySelector("#trash-counter");
        const infoBox = container.querySelector("#trash-info-box");
        const trashItems = container.querySelectorAll(".trash-item");

        trashItems.forEach(item => {
            this.makeKeyboardButton(item, () => {
                const tId = item.getAttribute("data-id");
                const trash = interaction.trashes.find(t => t.id === tId);
                if (!trash || item.classList.contains("cleaned")) return;

                audioMgr.playWaterDrop();
                item.classList.add("cleaned");
                item.tabIndex = -1;
                item.setAttribute("aria-disabled", "true");
                this.huntProgress.trashes.add(tId);

                counterEl.textContent = `已清理：${this.huntProgress.trashes.size} / ${interaction.trashes.length}`;

                infoBox.className = "trash-info-box fade-in";
                infoBox.innerHTML = `
                    <div class="info-title">🧹 清理成功：${trash.name}</div>
                    <div class="info-danger">⚠️ 危害警訊：${trash.danger}</div>
                `;

                if (this.huntProgress.trashes.size === interaction.trashes.length) {
                    audioMgr.playCorrect();
                    interaction._isCompleted = true;
                    setTimeout(() => {
                        infoBox.innerHTML += `
                            <div class="all-cleared-msg">
                                🌿 河岸恢復清爽了！小動物們都很感謝你！
                                <button id="btn-trash-continue" class="btn-primary" style="margin-top: 10px; width: 100%;">完成清理，繼續冒險 ➔</button>
                            </div>`;
                        const btnCont = infoBox.querySelector("#btn-trash-continue");
                        if (btnCont) {
                            btnCont.addEventListener("click", () => {
                                this.handleNextDialogue();
                            });
                        }
                    }, 400);
                }
            });
        });

        this.dom.interactionArea.appendChild(container);
    }

    // 7. 第三章：四大污染知識卡
    renderKnowledgeCardsInteraction(interaction) {
        const container = document.createElement("div");
        container.className = "interaction-panel panel-cards";
        container.innerHTML = `
            <div class="hunt-header">
                <span class="hunt-instruction">${interaction.instruction}</span>
                <span id="cards-counter" class="hunt-counter">已揭露真相：0 / ${interaction.cards.length}</span>
            </div>
            <div class="knowledge-cards-grid">
                ${interaction.cards.map(c => `
                    <div class="knowledge-card" data-id="${c.id}" aria-label="${c.title}">
                        <div class="card-front">
                            <div class="card-icon">${c.icon}</div>
                            <div class="card-badge">${c.badge}</div>
                            <h4 class="card-title">${c.title}</h4>
                            <div class="card-flip-hint">點擊翻開了解 ➜</div>
                        </div>
                        <div class="card-back hidden">
                            <div class="card-section">
                                <strong>【污染來源】</strong>
                                <p>${c.source}</p>
                            </div>
                            <div class="card-section">
                                <strong>【環境衝擊】</strong>
                                <p>${c.impact}</p>
                            </div>
                        </div>
                    </div>
                `).join("")}
            </div>
        `;

        const counterEl = container.querySelector("#cards-counter");
        const cards = container.querySelectorAll(".knowledge-card");

        cards.forEach(card => {
            this.makeKeyboardButton(card, () => {
                const cId = card.getAttribute("data-id");
                audioMgr.playWaterDrop();

                const back = card.querySelector(".card-back");
                const front = card.querySelector(".card-front");

                if (back.classList.contains("hidden")) {
                    back.classList.remove("hidden");
                    front.classList.add("hidden");
                    card.classList.add("revealed");
                    this.huntProgress.knowledgeCards.add(cId);
                } else {
                    back.classList.add("hidden");
                    front.classList.remove("hidden");
                }

                counterEl.textContent = `已揭露真相：${this.huntProgress.knowledgeCards.size} / ${interaction.cards.length}`;
                this.announce(card.textContent);

                if (this.huntProgress.knowledgeCards.size === interaction.cards.length) {
                    audioMgr.playCorrect();
                    interaction._isCompleted = true;
                    const clearedEl = container.querySelector(".all-cleared-msg");
                    if (!clearedEl) {
                        const msgBox = document.createElement("div");
                        msgBox.className = "all-cleared-msg fade-in";
                        msgBox.style.marginTop = "14px";
                        msgBox.innerHTML = `
                            ✨ 四大污染真相全數揭露！
                            <button id="btn-cards-continue" class="btn-primary" style="margin-top: 10px; width: 100%;">揭曉完畢，繼續冒險 ➔</button>
                        `;
                        container.appendChild(msgBox);
                        const btnCont = msgBox.querySelector("#btn-cards-continue");
                        if (btnCont) {
                            btnCont.addEventListener("click", () => {
                                this.handleNextDialogue();
                            });
                        }
                    }
                }
            });
        });

        this.dom.interactionArea.appendChild(container);
    }

    // 8. 第三章：四種污染危機行動挑戰
    renderCrisisScenariosInteraction(interaction) {
        let currentCrisisIndex = 0;
        const container = document.createElement("div");
        container.className = "interaction-panel panel-crisis";

        const renderCrisis = () => {
            const sc = interaction.scenarios[currentCrisisIndex];
            container.innerHTML = `
                <div class="quiz-seq-progress">危機行動抉擇：第 ${currentCrisisIndex + 1} 關 / 共 ${interaction.scenarios.length} 關</div>
                <div class="crisis-card">
                    <div class="crisis-icon">${sc.imageIcon}</div>
                    <h3 class="crisis-title">${sc.title}</h3>
                    <p class="crisis-desc">${sc.situation}</p>
                    <div id="crisis-feedback" class="quiz-feedback hidden"></div>
                    <div class="choice-buttons" id="crisis-buttons"></div>
                </div>
            `;

            const btnContainer = container.querySelector("#crisis-buttons");
            const feedbackEl = container.querySelector("#crisis-feedback");

            sc.options.forEach(opt => {
                const btn = document.createElement("button");
                btn.className = "btn-choice";
                btn.textContent = opt.text;
                btn.addEventListener("click", () => {
                    if (opt.correct) {
                        audioMgr.playCorrect();
                        btn.classList.add("correct");
                        feedbackEl.className = "quiz-feedback correct-feedback fade-in";
                        feedbackEl.innerHTML = `🌟 ${sc.explainCorrect}`;
                        this.announce(feedbackEl.textContent);
                        btnContainer.querySelectorAll("button").forEach(b => b.disabled = true);

                        setTimeout(() => {
                            if (currentCrisisIndex < interaction.scenarios.length - 1) {
                                currentCrisisIndex++;
                                renderCrisis();
                            } else {
                                interaction._isCompleted = true;
                                this.handleNextDialogue();
                            }
                        }, 1800);
                    } else {
                        audioMgr.playHint();
                        btn.classList.add("hint");
                        feedbackEl.className = "quiz-feedback hint-feedback fade-in";
                        feedbackEl.innerHTML = `💡 ${sc.explainHint}`;
                        this.announce(feedbackEl.textContent);
                    }
                });
                btnContainer.appendChild(btn);
            });
        };

        renderCrisis();
        this.dom.interactionArea.appendChild(container);
    }

    // 9. 終章：守護承諾卡與證書生成
    renderPledgeCertificateInteraction(interaction) {
        const container = document.createElement("div");
        container.className = "interaction-panel panel-pledge";
        container.innerHTML = `
            <div class="pledge-card">
                <div class="pledge-header">
                    <div class="pledge-symbol">📜</div>
                    <h3>《瓦磘溝守護誓約書》</h3>
                    <p>${interaction.prompt}</p>
                </div>
                <div class="pledge-input-group">
                    <label for="guardian-name">守護者姓名：</label>
                    <input type="text" id="guardian-name" class="input-name" value="${this.playerName}" maxlength="12" placeholder="請輸入姓名" />
                    <p class="privacy-note">姓名只留在這台裝置上，畫進證書後不會上傳。志同道河團隊｜<a class="privacy-mail" href="mailto:rivertogether0628@gmail.com">rivertogether0628@gmail.com</a></p>
                </div>
                <div class="pledge-promises">
                    ${interaction.defaultPromises.map((p, idx) => `
                        <label class="promise-item">
                            <input type="checkbox" class="promise-chk" checked data-text="${p}" />
                            <span class="promise-text">${p}</span>
                        </label>
                    `).join("")}
                </div>
                <button id="btn-submit-pledge" class="btn-primary btn-large">簽署承諾並領取守護者勳章！</button>
            </div>
        `;

        const nameInput = container.querySelector("#guardian-name");
        const btnSubmit = container.querySelector("#btn-submit-pledge");

        btnSubmit.addEventListener("click", () => {
            const enteredName = nameInput.value.trim();
            if (!enteredName) {
                let warn = container.querySelector("#pledge-name-warning");
                if (!warn) {
                    warn = document.createElement("p");
                    warn.id = "pledge-name-warning";
                    warn.className = "pledge-name-warning";
                    warn.setAttribute("role", "alert");
                    nameInput.insertAdjacentElement("afterend", warn);
                }
                warn.textContent = "請填寫守護者姓名喔！";
                this.announce("請填寫守護者姓名喔！");
                nameInput.focus();
                return;
            }

            this.playerName = enteredName;
            this.selectedPromises = [];
            container.querySelectorAll(".promise-chk:checked").forEach(chk => {
                this.selectedPromises.push(chk.getAttribute("data-text"));
            });

            audioMgr.playCorrect();
            interaction._isCompleted = true;
            this.saveProgress();
            this.handleNextDialogue();
        });

        this.dom.interactionArea.appendChild(container);
    }

    // 顯示小小守護者榮譽證書彈跳視窗（含 Canvas 繪製與一鍵下載）
    showCertificateModal() {
        audioMgr.playFanfare();
        const dateStr = new Date().toLocaleDateString("zh-TW", { year: "numeric", month: "long", day: "numeric" });

        this.showModal(`
            <div class="certificate-modal-wrapper">
                <div class="cert-congrats-header">
                    <h2>🏆 恭喜成為瓦磘溝小小守護者！</h2>
                    <p>感謝你為瓦磘溝找回失落的記憶，讓我們一同守護家鄉的美好河川！</p>
                </div>
                <div class="cert-canvas-container">
                    <canvas id="cert-canvas" width="800" height="560"></canvas>
                </div>
                <div class="cert-actions">
                    <button id="btn-download-cert" class="btn-primary">💾 下載榮譽證書圖片</button>
                    <button id="btn-print-cert" class="btn-secondary">🖨️ 列印證書</button>
                    <button id="btn-replay" class="btn-choice">🔄 再次探索</button>
                </div>
            </div>
        `, () => {
            // 繪製 Canvas 證書
            const canvas = document.getElementById("cert-canvas");
            if (canvas) {
                this.drawCertificate(canvas, this.playerName, dateStr);
            }

            // 下載證書
            const btnDownload = document.getElementById("btn-download-cert");
            if (btnDownload && canvas) {
                btnDownload.addEventListener("click", () => {
                    audioMgr.playWaterDrop();
                    const link = document.createElement("a");
                    link.download = `瓦磘溝小小守護者證書_${this.playerName}.png`;
                    link.href = canvas.toDataURL("image/png");
                    link.click();
                });
            }

            // 列印證書
            const btnPrint = document.getElementById("btn-print-cert");
            if (btnPrint && canvas) {
                btnPrint.addEventListener("click", () => {
                    const win = window.open("");
                    win.document.write(`<img src="${canvas.toDataURL("image/png")}" style="width:100%;max-width:800px;display:block;margin:auto;" onload="window.print();window.close();"/>`);
                });
            }

            // 再次探索
            const btnReplay = document.getElementById("btn-replay");
            if (btnReplay) {
                btnReplay.addEventListener("click", () => {
                    this.closeModal();
                    this.resetGame();
                });
            }
        });
    }

    // 繪製高解析度榮譽證書 Canvas（Claymorphism + Fredoka/Nunito 風格）
    drawCertificate(canvas, name, dateStr) {
        const ctx = canvas.getContext("2d");
        const w = canvas.width;
        const h = canvas.height;
        const FONT_H = "'Fredoka', 'Nunito', 'Noto Sans TC', sans-serif";
        const FONT_B = "'Nunito', 'Noto Sans TC', sans-serif";

        // Claymorphism 漸層背景
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, "#F0FDFA");
        grad.addColorStop(0.5, "#CCFBF1");
        grad.addColorStop(1, "#BAE6FD");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // 波浪裝飾橢圓
        ctx.fillStyle = "rgba(13, 148, 136, 0.08)";
        ctx.beginPath();
        ctx.ellipse(w / 2, h + 60, w * 0.75, 100, 0, 0, Math.PI * 2);
        ctx.fill();

        // 外框陰影（Claymorphism 立體感）
        ctx.fillStyle = "rgba(13, 148, 136, 0.15)";
        ctx.beginPath();
        ctx.roundRect(16, 16, w - 32, h - 32, 20);
        ctx.fill();

        // 主邊框
        ctx.strokeStyle = "#0D9488";
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.roundRect(20, 20, w - 40, h - 40, 18);
        ctx.stroke();

        // 內框
        ctx.strokeStyle = "#2DD4BF";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(30, 30, w - 60, h - 60, 14);
        ctx.stroke();

        // 四角像素菱形裝飾
        [[45, 45], [w - 45, 45], [45, h - 45], [w - 45, h - 45]].forEach(([cx, cy]) => {
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = "#0D9488";
            ctx.fillRect(-6, -6, 12, 12);
            ctx.restore();
        });

        // 頂部橫線
        ctx.fillStyle = "#0D9488";
        ctx.fillRect(60, 50, w - 120, 6);
        ctx.fillStyle = "#2DD4BF";
        ctx.fillRect(80, 60, w - 160, 3);

        // 主標題（Fredoka 字型）
        ctx.textAlign = "center";
        ctx.fillStyle = "#0F4C45";
        ctx.font = `700 34px ${FONT_H}`;
        ctx.fillText("《瓦磘溝探索之旅》榮譽認證", w / 2, 108);

        ctx.fillStyle = "#0D9488";
        ctx.font = `600 18px ${FONT_H}`;
        ctx.fillText("RIVER GUARDIAN CERTIFICATE ｜ 志同道河", w / 2, 136);

        // 分隔線
        ctx.strokeStyle = "#A7F3D0";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(100, 148);
        ctx.lineTo(w - 100, 148);
        ctx.stroke();

        // 授予文字
        ctx.fillStyle = "#475569";
        ctx.font = `600 18px ${FONT_B}`;
        ctx.fillText("茲證明優秀學童", w / 2, 185);

        // 玩家姓名（金色強調）
        ctx.fillStyle = "#D97706";
        ctx.font = `700 42px ${FONT_H}`;
        ctx.fillText(name, w / 2, 236);

        // 金色底線
        ctx.strokeStyle = "#F59E0B";
        ctx.lineWidth = 5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(w / 2 - 170, 250);
        ctx.lineTo(w / 2 + 170, 250);
        ctx.stroke();

        // 分隔線
        ctx.strokeStyle = "#A7F3D0";
        ctx.lineWidth = 2;
        ctx.lineCap = "square";
        ctx.beginPath();
        ctx.moveTo(100, 268);
        ctx.lineTo(w - 100, 268);
        ctx.stroke();

        // 獎狀說明內文
        ctx.fillStyle = "#334155";
        ctx.font = `600 16px ${FONT_B}`;
        ctx.fillText("成功完成瓦磘溝全章節探索，找回失落的三枚河川記憶碎片：", w / 2, 295);
        ctx.fillText("【歷史之石】地方記憶  •  【生態之葉】動植物棲地  •  【守護之水】無污染行動", w / 2, 318);

        ctx.fillStyle = "#0F4C45";
        ctx.font = `700 15px ${FONT_B}`;
        ctx.fillText("並許下守護河川的誠摯承諾，特此頒發本證書以資表揚！", w / 2, 342);

        // 三枚勳章 emoji
        ctx.font = "32px sans-serif";
        ctx.fillText("🪨       🍃       💧", w / 2, 395);

        // 底部橫線
        ctx.fillStyle = "#0D9488";
        ctx.fillRect(60, 418, w - 120, 5);
        ctx.fillStyle = "#A7F3D0";
        ctx.fillRect(80, 426, w - 160, 2);

        // 頒發單位
        ctx.textAlign = "left";
        ctx.font = `400 14px ${FONT_B}`;
        ctx.fillStyle = "#64748B";
        ctx.fillText(`認證日期：${dateStr}`, 65, 465);
        ctx.fillText("守護夥伴：河爺爺・小水滴・小白鷺・泥土守護精靈", 65, 484);

        ctx.textAlign = "right";
        ctx.fillStyle = "#0D9488";
        ctx.font = `700 16px ${FONT_H}`;
        ctx.fillText("志同道河 River Adventure Project", w - 65, 465);
        ctx.font = `400 13px ${FONT_B}`;
        ctx.fillStyle = "#64748B";
        ctx.fillText("瓦磘溝環境守護教育推廣小組 敬頒", w - 65, 484);

        // 像素風印信（右下角）
        const sx = w - 130, sy = 496;
        const sc = ["#0D9488", "#2DD4BF", "#A7F3D0"];
        [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]].forEach(([r, c]) => {
            ctx.fillStyle = sc[(r + c) % 3];
            ctx.fillRect(sx + c * 10, sy + r * 10, 8, 8);
        });
    }

    // 章節快速選單視窗
    showChapterSelectModal() {
        audioMgr.playWaterDrop();
        this.showModal(`
            <div class="chapters-modal">
                <h3>🗺️ 瓦磘溝章節導覽</h3>
                <div class="chapter-list">
                    ${this.story.chapters.map((chap, idx) => `
                        <div class="chapter-item ${idx === this.currentChapterIndex ? "current" : ""}" data-idx="${idx}">
                            <div class="chap-badge">${chap.number}</div>
                            <div class="chap-info">
                                <div class="chap-name">${chap.title}</div>
                                <div class="chap-time">⏱️ ${chap.duration}</div>
                            </div>
                            <button class="btn-choice btn-goto" data-idx="${idx}">
                                ${idx === this.currentChapterIndex ? "當前進度" : "前往"}
                            </button>
                        </div>
                    `).join("")}
                </div>
            </div>
        `, () => {
            document.querySelectorAll(".btn-goto").forEach(btn => {
                btn.addEventListener("click", () => {
                    const idx = parseInt(btn.getAttribute("data-idx"), 10);
                    this.closeModal();
                    this.startChapter(idx, 0);
                });
            });
        });
    }

    // 通用彈跳視窗展示
    showModal(contentHtml, onMounted) {
        if (!this.dom.modalOverlay || !this.dom.modalContent) return;
        this._modalReturnFocus = document.activeElement;
        this.dom.modalContent.innerHTML = contentHtml;
        this.dom.modalOverlay.classList.remove("hidden");
        this.dom.modalOverlay.classList.add("active");
        this.dom.modalOverlay.setAttribute("aria-hidden", "false");

        const dialog = this.dom.modalOverlay.querySelector(".modal-container");
        if (dialog) {
            const heading = this.dom.modalContent.querySelector("h1, h2, h3, h4");
            if (heading) {
                if (!heading.id) heading.id = "modal-dialog-title";
                dialog.setAttribute("aria-labelledby", heading.id);
                dialog.removeAttribute("aria-label");
            } else {
                dialog.removeAttribute("aria-labelledby");
                dialog.setAttribute("aria-label", "視窗");
            }
        }

        const focusables = this.getModalFocusables();
        if (focusables[0]) focusables[0].focus();

        if (onMounted) onMounted();
    }

    // 關閉彈跳視窗
    closeModal() {
        if (!this.dom.modalOverlay) return;
        this.dom.modalOverlay.classList.remove("active");
        this.dom.modalOverlay.classList.add("hidden");
        this.dom.modalOverlay.setAttribute("aria-hidden", "true");
        const back = this._modalReturnFocus;
        this._modalReturnFocus = null;
        if (back && typeof back.focus === "function" && document.contains(back) && this.isFocusable(back)) {
            back.focus();
        }
    }

    // 晃動元素（答錯提示）
    shakeElement(el) {
        if (!el) return;
        el.classList.add("shake-anim");
        setTimeout(() => {
            el.classList.remove("shake-anim");
        }, 500);
    }
}

