const path = require('path');

module.exports = {
  mode: 'production',
  devtool: 'cheap-module-source-map',

  entry: {
    contentscript: './index.jsx',
    netflix_contentscript: './netflix_index.jsx',
  },

  output: {
    path: path.resolve(__dirname),
    filename: '[name].js',
  },

  module: {
    rules: [
      {
        test: /\.(js|jsx)$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            presets: ['@babel/preset-env', '@babel/preset-react'],
          },
        },
      },
      {
        test: /\.css$/,
        use: ['style-loader', 'css-loader'],
      },
    ],
  },

  plugins: [],

  resolve: {
    extensions: ['.js', '.jsx'],
  },
};