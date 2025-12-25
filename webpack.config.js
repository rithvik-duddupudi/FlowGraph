/* eslint-disable @typescript-eslint/no-var-requires */
const path = require('path');

const webviewConfig = {
  name: 'webview',
  mode: 'development',
  target: 'web',
  entry: './src/webview/index.tsx', // We will create this
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'webview.js',
    libraryTarget: 'umd', // Important for VS Code webviews sometimes, though <script> tag usually handles it
  },
  resolve: {
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.css'],
  },
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        use: 'ts-loader',
        exclude: /node_modules/,
      },
      {
        test: /\.css$/,
        use: ['style-loader', 'css-loader'],
      },
    ],
  },
  devtool: 'nosources-source-map',
  performance: {
    maxEntrypointSize: 512000,
    maxAssetSize: 512000,
  }
};

const extensionConfig = {
  name: 'extension',
  mode: 'development',
  target: 'node',
  entry: './src/extension.ts', // We will create this
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'extension.js',
    libraryTarget: 'commonjs',
  },
  resolve: {
    extensions: ['.ts', '.js'],
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        use: 'ts-loader',
        exclude: /node_modules/,
      },
    ],
  },
  externals: {
    vscode: 'commonjs vscode', // Ignore vscode module
  },
  devtool: 'nosources-source-map',
};

module.exports = [webviewConfig, extensionConfig];
