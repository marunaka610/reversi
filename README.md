# Reversi

ブラウザで遊べるリバーシ（オセロ）です。CPU と対戦できます。

- 2人対戦、または CPU 対戦（先手・後手を選べる）
- CPU の思考エンジンは5種類
  - ランダム
  - α-β よわい（2手読み＋ノイズ）
  - α-β ふつう（4手読み、残り10マスから完全読み）
  - α-β つよい（1.5秒の反復深化、残り16マスから完全読み）
  - MCTS（UCT、1.5秒）
- CPU は Web Worker の中で考えるので、考えている間も画面は固まらない
- ヒント（つよい α-β が最善手を表示）、待った、棋譜表示

## 開発

Node.js 22.18 以上が必要です（テストは Node 組み込みのテストランナーで TypeScript をそのまま実行します）。

```sh
npm install
npm run dev      # http://localhost:5173
npm test         # ルール(perft)と AI のテスト
npm run build    # dist/ に出力
npm run arena -- 10 hard mcts   # エンジン同士を10局対戦させる
```

## 構成

```
src/logic/board.ts    ルール（盤面は Int8Array(64)、不変）
src/ai/engine.ts      α-β 探索 / 終盤完全読み / MCTS / 評価関数
src/ai/worker.ts      Web Worker のエントリ
src/ai/client.ts      UI から Worker を呼ぶ（中断可能）
src/ui/App.tsx        画面
infra/site.yml        AWS（S3 + CloudFront + GitHub Actions 用 IAM ロール）
.github/workflows/    テスト・ビルド・デプロイ
scripts/arena.ts      エンジン同士の対戦
```

### AI について

- **α-β**: negamax 形式。反復深化で前の深さの結果の良い順に手を読み、時間切れになったら最後に読み終わった深さの結果を使う。評価関数は「位置の重み（隅は高く、隅の隣は低い）」「着手可能数の差」「終盤は石数」の組み合わせ
- **完全読み**: 残りマスが少なくなったら終局まで読み切って最終石差を出す。相手の打てる手が少なくなる手から読む（速さ優先の手順）
- **MCTS**: UCB1 で手を選び、ランダムに終局まで打つ（プレイアウト）を繰り返す。評価関数を使わないので、α-β より弱いのが普通
- テストでは、α-β の値が枝刈りなしの minimax と一致すること、完全読みが総当たりと一致すること、perft が既知の値（4, 12, 56, 244, …, 390216）と一致することを確認している

## AWS へのデプロイ

S3（非公開）に置いて CloudFront で配信します。時間課金のリソースはなく、趣味の利用なら S3 のわずかな保存料程度でほぼ無料です。

1. **スタックを作る**（初回のみ。AWS CloudShell などで）

   ```sh
   aws cloudformation deploy \
     --stack-name reversi-site \
     --template-file infra/site.yml \
     --capabilities CAPABILITY_IAM \
     --region ap-northeast-1
   # すでに GitHub の OIDC プロバイダをこのアカウントに作っている場合は
   #   --parameter-overrides CreateOidcProvider=false
   aws cloudformation describe-stacks --stack-name reversi-site \
     --query 'Stacks[0].Outputs' --output table --region ap-northeast-1
   ```

2. **GitHub に登録**（Settings → Secrets and variables → Actions → Variables）

   | 名前 | 値 |
   | --- | --- |
   | `AWS_ROLE_ARN` | 出力の DeployRoleArn |
   | `S3_BUCKET` | 出力の BucketName |
   | `CLOUDFRONT_DISTRIBUTION_ID` | 出力の DistributionId |
   | `AWS_REGION` | `ap-northeast-1`（省略時もこの値） |

3. main に push すると、テスト・ビルドのあと S3 に配置され、出力の SiteUrl で遊べる

片付けるときは、バケットを空にしてからスタックを削除します。

```sh
aws s3 rm s3://<BucketName> --recursive
aws cloudformation delete-stack --stack-name reversi-site --region ap-northeast-1
```

## 旧バージョン

2021年版（Create React App、`docs/` に置いて GitHub Pages で配信）は git の履歴にあります。オンライン対戦用のサーバーは [reversi-server](https://github.com/marunaka610/reversi-server)（Rust + GraphQL + MySQL）。
